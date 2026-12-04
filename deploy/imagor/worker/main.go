package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"maps"
	"net/http"
	"net/url"
	"os"
	"path"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

var variants = []string{"small", "view"}
var workerLogEnabled bool
var warmCursor atomic.Uint64
var deleteCursor atomic.Uint64

func nextBackend(cfg config, cursor *atomic.Uint64) config {
	if cfg.secondaryBackendURL != "" && cursor.Add(1)%2 == 0 {
		cfg.backendURL = cfg.secondaryBackendURL
	}
	return cfg
}

type config struct {
	provider            string
	backendURL          string
	secondaryBackendURL string
	imagorLocalURL      string
	secret              string
	logEnabled          bool
	resultEndpoint      string
	resultBucket        string
	resultBaseDir       string
	resultPublicURL     string
	resultRegion        string
	accessKey           string
	secretKey           string
	interval            time.Duration
	idlePoll            time.Duration
	concurrency         int
	cloudflareZone      string
	cloudflareToken     string
}

type warmJob struct {
	ImageID      string            `json:"imageId"`
	CollectionID string            `json:"collectionId"`
	Version      int               `json:"version"`
	URLs         map[string]string `json:"urls"`
}

type deleteJob struct {
	JobID         string   `json:"jobId"`
	ImageID       string   `json:"imageId"`
	CollectionID  string   `json:"collectionId"`
	Keys          []string `json:"keys"`
	URLs          []string `json:"urls"`
	TransformURLs []string `json:"transformUrls"`
}

type warmComplete struct {
	Accepted     bool     `json:"accepted"`
	Ready        bool     `json:"ready"`
	ObsoleteKeys []string `json:"obsoleteKeys"`
	ObsoleteURLs []string `json:"obsoleteUrls"`
}

// Generate JSON (a valid YAML subset) without shell interpolation of secrets.
// The original bucket remains the default for all existing Pixieset URLs.
func writeRouterConfig(filename string) error {
	get := func(k string) string { return strings.TrimSpace(os.Getenv(k)) }
	primary := map[string]string{
		"name":              get("S3_LOADER_BUCKET"),
		"region":            env("AWS_LOADER_REGION", env("AWS_REGION", "auto")),
		"endpoint":          env("S3_LOADER_ENDPOINT", get("S3_ENDPOINT")),
		"access_key_id":     env("AWS_LOADER_ACCESS_KEY_ID", get("AWS_ACCESS_KEY_ID")),
		"secret_access_key": env("AWS_LOADER_SECRET_ACCESS_KEY", get("AWS_SECRET_ACCESS_KEY")),
	}
	if primary["name"] == "" || primary["endpoint"] == "" || primary["access_key_id"] == "" || primary["secret_access_key"] == "" {
		return errors.New("existing S3 loader requires bucket, endpoint and credentials")
	}
	// R2 and account-level S3 credentials can be shared across buckets.
	// Bunny credentials are zone-specific, so its secondary source zone needs
	// its own read-only credentials rather than reusing the primary zone key.
	airpix := maps.Clone(primary)
	if strings.EqualFold(env("STORAGE_PROVIDER", "r2"), "bunny") {
		airpix = map[string]string{
			"name":              get("PIUPHOTO_S3_LOADER_BUCKET"),
			"region":            get("PIUPHOTO_AWS_LOADER_REGION"),
			"endpoint":          get("PIUPHOTO_S3_LOADER_ENDPOINT"),
			"access_key_id":     get("PIUPHOTO_AWS_LOADER_ACCESS_KEY_ID"),
			"secret_access_key": get("PIUPHOTO_AWS_LOADER_SECRET_ACCESS_KEY"),
		}
		if airpix["name"] == "" || airpix["endpoint"] == "" ||
			airpix["region"] == "" || airpix["access_key_id"] == "" ||
			airpix["secret_access_key"] == "" {
			return errors.New("Bunny PiuPhoto routing requires PIUPHOTO_S3_LOADER_BUCKET, PIUPHOTO_S3_LOADER_ENDPOINT, PIUPHOTO_AWS_LOADER_REGION, PIUPHOTO_AWS_LOADER_ACCESS_KEY_ID and PIUPHOTO_AWS_LOADER_SECRET_ACCESS_KEY")
		}
		if airpix["access_key_id"] != airpix["name"] {
			return errors.New("for Bunny PiuPhoto routing, PIUPHOTO_AWS_LOADER_ACCESS_KEY_ID must equal PIUPHOTO_S3_LOADER_BUCKET")
		}
	} else {
		airpix["name"] = "airpix"
	}
	data, err := json.Marshal(map[string]any{
		"routing_pattern": "^(?P<bucket>piuphoto)/(?P<path>.+)$",
		"default_bucket":  primary,
		"rules":           []map[string]any{{"match": "piuphoto", "bucket": airpix}},
	})
	if err != nil {
		return err
	}
	return os.WriteFile(filename, data, 0600)
}

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--validate-config" {
		if _, err := loadConfig(); err != nil {
			log.Fatal(err)
		}
		log.Printf("Imagor storage provider configuration is valid")
		return
	}
	if len(os.Args) == 3 && os.Args[1] == "--write-router" {
		if err := writeRouterConfig(os.Args[2]); err != nil {
			log.Fatal(err)
		}
		return
	}
	workerLogEnabled = envBool("IMAGOR_CACHE_WORKER_LOG_ENABLED", false)
	if !envBool("IMAGOR_CACHE_WORKER_ENABLED", true) {
		workerLogf("imagor cache worker disabled")
		return
	}
	cfg, err := loadConfig()
	if err != nil {
		workerErrorf("imagor cache worker disabled: %v", err)
		return
	}
	log.Printf("imagor cache worker starting: primaryBackend=%s secondaryBackendConfigured=%t localImagor=%s sourceBucket=%s resultBucket=%s concurrency=%d", cfg.backendURL, cfg.secondaryBackendURL != "", cfg.imagorLocalURL, env("S3_LOADER_BUCKET", "<missing>"), cfg.resultBucket, cfg.concurrency)
	waitForImagor(cfg)

	workerLogf(
		"imagor cache worker started: backend=%s bucket=%s interval=%s concurrency=%d debugLogs=%t",
		cfg.backendURL,
		cfg.resultBucket,
		cfg.interval,
		cfg.concurrency,
		cfg.logEnabled,
	)
	tracef(
		cfg,
		"runtime config: imagorLocal=%s sourceBucket=%s sourceEndpoint=%s sourceRegion=%s resultBucket=%s resultEndpoint=%s resultPublicURL=%s resultRegion=%s resultBaseDir=%s signer=%s truncate=%s",
		cfg.imagorLocalURL,
		env("S3_LOADER_BUCKET", "<missing>"),
		env("S3_LOADER_ENDPOINT", "<missing>"),
		env("AWS_LOADER_REGION", "auto"),
		cfg.resultBucket,
		cfg.resultEndpoint,
		cfg.resultPublicURL,
		cfg.resultRegion,
		cfg.resultBaseDir,
		env("IMAGOR_SIGNER_TYPE", "sha256"),
		env("IMAGOR_SIGNER_TRUNCATE", "40"),
	)
	for workerID := 1; workerID <= cfg.concurrency; workerID++ {
		go warmLoop(cfg, workerID)
	}

	// Keep delete cleanup independent from warming so removing images never has
	// to wait behind a long gallery-cache backlog.
	for {
		deleted := processDelete(nextBackend(cfg, &deleteCursor))
		if deleted {
			time.Sleep(250 * time.Millisecond)
		} else {
			time.Sleep(cfg.idlePoll)
		}
	}
}

func waitForImagor(cfg config) {
	healthURL := strings.TrimRight(cfg.imagorLocalURL, "/") + "/healthcheck"
	log.Printf("imagor cache worker waiting for local healthcheck: %s", healthURL)
	tracef(cfg, "waiting for Imagor healthcheck: url=%s", healthURL)
	for {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, healthURL, nil)
		if err == nil {
			resp, requestErr := http.DefaultClient.Do(req)
			if requestErr == nil {
				_, _ = io.Copy(io.Discard, resp.Body)
				_ = resp.Body.Close()
				if resp.StatusCode >= 200 && resp.StatusCode < 300 {
					log.Printf("imagor cache worker local healthcheck ready: status=%d", resp.StatusCode)
					tracef(cfg, "Imagor healthcheck ready: status=%d", resp.StatusCode)
					cancel()
					return
				}
				tracef(cfg, "Imagor healthcheck not ready: status=%d", resp.StatusCode)
			} else {
				tracef(cfg, "Imagor healthcheck failed: %v", requestErr)
			}
		}
		cancel()
		time.Sleep(time.Second)
	}
}

func loadConfig() (config, error) {
	publicResultURL := env("S3_RESULT_STORAGE_PUBLIC_URL", "")
	// For Bunny, STORAGE_PUBLIC_URL belongs to the backend's original-object
	// Pull Zone. Never use it for processed results in the separate cache zone.
	if !strings.EqualFold(env("STORAGE_PROVIDER", "r2"), "bunny") && publicResultURL == "" {
		publicResultURL = env("STORAGE_PUBLIC_URL", "")
	}
	cfg := config{
		backendURL:          strings.TrimRight(env("BACKEND_INTERNAL_URL", ""), "/"),
		secondaryBackendURL: strings.TrimRight(env("PIUPHOTO_BACKEND_INTERNAL_URL", ""), "/"),
		imagorLocalURL:      strings.TrimRight(env("IMAGOR_LOCAL_URL", "http://127.0.0.1:8000"), "/"),
		secret:              strings.TrimSpace(env("IMAGOR_SECRET", "")),
		logEnabled:          envBool("IMAGOR_CACHE_WORKER_LOG_ENABLED", false),
		resultEndpoint:      strings.TrimRight(env("S3_RESULT_STORAGE_ENDPOINT", ""), "/"),
		resultBucket:        strings.TrimSpace(env("S3_RESULT_STORAGE_BUCKET", "")),
		resultBaseDir:       strings.Trim(env("S3_RESULT_STORAGE_BASE_DIR", ""), "/"),
		resultPublicURL:     strings.TrimRight(publicResultURL, "/"),
		resultRegion:        strings.TrimSpace(env("AWS_RESULT_STORAGE_REGION", "")),
		accessKey:           strings.TrimSpace(env("AWS_RESULT_STORAGE_ACCESS_KEY_ID", "")),
		secretKey:           strings.TrimSpace(env("AWS_RESULT_STORAGE_SECRET_ACCESS_KEY", "")),
		interval:            envDuration("IMAGOR_CACHE_WORKER_INTERVAL", 250*time.Millisecond),
		idlePoll:            envDuration("IMAGOR_CACHE_WORKER_IDLE_POLL", 2*time.Second),
		concurrency:         envInt("IMAGOR_CACHE_WORKER_CONCURRENCY", 2),
		cloudflareZone:      strings.TrimSpace(env("CLOUDFLARE_ZONE_ID", "")),
		cloudflareToken:     strings.TrimSpace(env("CLOUDFLARE_API_TOKEN", "")),
	}

	if style := strings.ToLower(env("IMAGOR_RESULT_STORAGE_PATH_STYLE", "digest")); style != "digest" {
		return cfg, fmt.Errorf("IMAGOR_RESULT_STORAGE_PATH_STYLE must be digest, got %q", style)
	}
	if cfg.resultPublicURL != "" {
		publicURL, err := url.Parse(cfg.resultPublicURL)
		if err != nil || publicURL.Scheme != "https" || publicURL.Host == "" ||
			publicURL.RawQuery != "" || publicURL.Fragment != "" {
			return cfg, errors.New("S3_RESULT_STORAGE_PUBLIC_URL must be an HTTPS cache Pull Zone/custom-domain root without query or fragment")
		}
		if strings.EqualFold(env("STORAGE_PROVIDER", "r2"), "bunny") {
			storageAPI, parseErr := url.Parse(cfg.resultEndpoint)
			if parseErr == nil && strings.EqualFold(publicURL.Host, storageAPI.Host) {
				return cfg, errors.New("for Bunny, S3_RESULT_STORAGE_PUBLIC_URL must be the processed-cache Pull Zone URL, not the Bunny S3 API endpoint")
			}
		}
	}
	if cfg.backendURL == "" || cfg.secret == "" {
		return cfg, errors.New("BACKEND_INTERNAL_URL and IMAGOR_SECRET are required")
	}
	if cfg.resultEndpoint == "" || cfg.resultBucket == "" {
		missing := []string{}
		if cfg.resultEndpoint == "" {
			missing = append(missing, "S3_RESULT_STORAGE_ENDPOINT")
		}
		if cfg.resultBucket == "" {
			missing = append(missing, "S3_RESULT_STORAGE_BUCKET")
		}
		return cfg, fmt.Errorf("missing required Imagor result-storage env: %s", strings.Join(missing, ", "))
	}
	if cfg.accessKey == "" || cfg.secretKey == "" {
		return cfg, errors.New("AWS result-storage credentials are required")
	}
	providerSettings, err := resolveStorageProviderSettings(
		env("STORAGE_PROVIDER", "r2"),
		env("S3_LOADER_ENDPOINT", ""),
		cfg.resultEndpoint,
		env("AWS_LOADER_REGION", ""),
		cfg.resultRegion,
		env("S3_LOADER_BUCKET", ""),
		cfg.resultBucket,
		env("AWS_LOADER_ACCESS_KEY_ID", ""),
		cfg.accessKey,
	)
	if err != nil {
		return cfg, err
	}
	cfg.provider = providerSettings.provider
	cfg.resultRegion = providerSettings.resultRegion
	if cfg.interval < 100*time.Millisecond {
		cfg.interval = 100 * time.Millisecond
	}
	if cfg.idlePoll < 500*time.Millisecond {
		cfg.idlePoll = 500 * time.Millisecond
	}
	if cfg.concurrency < 1 {
		cfg.concurrency = 1
	}
	if cfg.concurrency > 4 {
		cfg.concurrency = 4
	}
	return cfg, nil
}

func warmLoop(cfg config, workerID int) {
	for {
		tracef(cfg, "warm worker poll started: worker=%d", workerID)
		warmed := processWarm(nextBackend(cfg, &warmCursor))
		tracef(cfg, "warm worker poll finished: worker=%d warmJob=%t", workerID, warmed)
		if warmed {
			time.Sleep(cfg.interval)
		} else {
			time.Sleep(cfg.idlePoll)
		}
	}
}

func processWarm(cfg config) bool {
	tracef(cfg, "requesting warm job from backend")
	var response struct {
		Data *warmJob `json:"data"`
	}
	if err := postJSON(cfg, "/internal/imagor-cache/claim", map[string]any{}, &response); err != nil {
		workerErrorf("cache claim failed: %v", err)
		return false
	}
	if response.Data == nil {
		tracef(cfg, "no eligible warm job returned")
		return false
	}

	job := response.Data
	jobStarted := time.Now()
	tracef(
		cfg,
		"warm job claimed: image=%s gallery=%s version=%d variants=%d",
		job.ImageID,
		job.CollectionID,
		job.Version,
		len(variants),
	)
	keys := make(map[string]string, len(variants))
	publicURLs := make(map[string]string, len(variants))
	for _, variant := range variants {
		rawURL := strings.TrimSpace(job.URLs[variant])
		if rawURL == "" {
			failWarm(cfg, job, fmt.Errorf("missing %s URL", variant))
			return true
		}
		tracef(cfg, "variant started: image=%s variant=%s", job.ImageID, variant)
		key, publicURL, err := warmAndVerify(cfg, rawURL)
		if err != nil {
			failWarm(cfg, job, fmt.Errorf("%s: %w", variant, err))
			return true
		}
		keys[variant] = key
		if publicURL != "" {
			publicURLs[variant] = publicURL
		}
		tracef(
			cfg,
			"variant cached: image=%s variant=%s key=%s",
			job.ImageID,
			variant,
			key,
		)
	}

	var completed struct {
		Data warmComplete `json:"data"`
	}
	payload := map[string]any{
		"collectionId": job.CollectionID,
		"success":      true,
		"keys":         keys,
		"urls":         publicURLs,
	}
	endpoint := "/internal/imagor-cache/complete/" + url.PathEscape(job.ImageID)
	tracef(cfg, "sending completion callback: image=%s", job.ImageID)
	if err := postJSON(cfg, endpoint, payload, &completed); err != nil {
		workerErrorf("cache completion callback failed for %s: %v", job.ImageID, err)
		return true
	}

	if !completed.Data.Accepted {
		_ = deleteResultObjects(cfg, mapValues(keys), mapValues(publicURLs))
		return true
	}
	if len(completed.Data.ObsoleteKeys) > 0 {
		if err := deleteResultObjects(cfg, completed.Data.ObsoleteKeys, completed.Data.ObsoleteURLs); err != nil {
			workerErrorf("obsolete result-cache cleanup failed: %v", err)
		}
	}
	workerLogf(
		"imagor result cache ready: image=%s gallery=%s galleryReady=%t duration=%s",
		job.ImageID,
		job.CollectionID,
		completed.Data.Ready,
		time.Since(jobStarted).Round(time.Millisecond),
	)
	return true
}

func failWarm(cfg config, job *warmJob, cause error) {
	payload := map[string]any{
		"collectionId": job.CollectionID,
		"success":      false,
		"error":        cause.Error(),
	}
	endpoint := "/internal/imagor-cache/complete/" + url.PathEscape(job.ImageID)
	var ignored any
	if err := postJSON(cfg, endpoint, payload, &ignored); err != nil {
		workerErrorf("cache failure callback failed for %s: %v", job.ImageID, err)
	}
	workerErrorf("imagor result cache warm failed: image=%s backend=%s error=%v", job.ImageID, cfg.backendURL, cause)
}

func processDelete(cfg config) bool {
	var response struct {
		Data *deleteJob `json:"data"`
	}
	if err := postJSON(cfg, "/internal/imagor-cache/delete/claim", map[string]any{}, &response); err != nil {
		workerErrorf("cache delete claim failed: %v", err)
		return false
	}
	if response.Data == nil {
		tracef(cfg, "no cache delete job returned")
		return false
	}
	job := response.Data
	keys := append([]string{}, job.Keys...)
	publicURLs := append([]string{}, job.URLs...)

	// On-demand thumbnails are never pre-registered as permanent cache rows.
	// Their signed Imagor URL is enough to deterministically derive the Result
	// Storage key, so delete still removes every cached copy of the image.
	for _, rawURL := range job.TransformURLs {
		key, keyErr := resultStorageKey(cfg, rawURL)
		if keyErr != nil {
			workerErrorf("cache transform delete key failed for %s: %v", job.ImageID, keyErr)
			continue
		}
		keys = append(keys, key)
		publicURLs = append(publicURLs, publicResultURL(cfg, key))
	}

	tracef(
		cfg,
		"delete job claimed: job=%s image=%s objects=%d transforms=%d",
		job.JobID,
		job.ImageID,
		len(keys),
		len(job.TransformURLs),
	)
	err := deleteResultObjects(cfg, keys, publicURLs)
	payload := map[string]any{"success": err == nil}
	if err != nil {
		payload["error"] = err.Error()
	}
	endpoint := "/internal/imagor-cache/delete/complete/" + url.PathEscape(job.JobID)
	var ignored any
	if callbackErr := postJSON(cfg, endpoint, payload, &ignored); callbackErr != nil {
		workerErrorf("cache delete callback failed for %s: %v", job.JobID, callbackErr)
	}
	if err != nil {
		workerErrorf("imagor result cache delete failed: job=%s error=%v", job.JobID, err)
	} else {
		workerLogf("imagor result cache deleted: job=%s image=%s", job.JobID, job.ImageID)
	}
	return true
}

func warmAndVerify(cfg config, rawURL string) (string, string, error) {
	key, err := resultStorageKey(cfg, rawURL)
	if err != nil {
		return "", "", err
	}

	localURL, err := rewriteImagorURL(cfg.imagorLocalURL, rawURL)
	if err != nil {
		return "", "", err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()
	requestStarted := time.Now()
	tracef(cfg, "Imagor transform request started: resultKey=%s", key)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, localURL, nil)
	if err != nil {
		return "", "", err
	}
	// Keep cache warming format-neutral. Advertising AVIF/WebP makes Imagor's
	// auto-format feature rewrite the processing path, producing a different
	// digest key from the signed URL key that this worker verifies and publishes.
	req.Header.Set("Accept", "image/*,*/*;q=0.8")
	req.Header.Set("User-Agent", "gallerista-imagor-cache-worker/1.0")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", "", err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		data, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
		return "", "", fmt.Errorf("imagor returned HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(data)))
	}
	responseBytes, copyErr := io.Copy(io.Discard, resp.Body)
	closeErr := resp.Body.Close()
	tracef(
		cfg,
		"Imagor transform response: status=%d contentType=%q bytes=%d duration=%s resultKey=%s",
		resp.StatusCode,
		resp.Header.Get("Content-Type"),
		responseBytes,
		time.Since(requestStarted).Round(time.Millisecond),
		key,
	)
	if copyErr != nil {
		return "", "", copyErr
	}
	if closeErr != nil {
		return "", "", closeErr
	}

	var headErr error
	for attempt := 0; attempt < 6; attempt++ {
		tracef(cfg, "object-store verify started: provider=%s attempt=%d key=%s", cfg.provider, attempt+1, key)
		headErr = s3Request(cfg, http.MethodHead, key)
		if headErr == nil {
			tracef(cfg, "object-store verify succeeded: provider=%s attempt=%d key=%s", cfg.provider, attempt+1, key)
			break
		}
		tracef(cfg, "object-store verify failed: provider=%s attempt=%d key=%s error=%v", cfg.provider, attempt+1, key, headErr)
		time.Sleep(time.Duration(attempt+1) * 350 * time.Millisecond)
	}
	if headErr != nil {
		return "", "", fmt.Errorf("%s Result Storage did not confirm %s: %w", cfg.provider, key, headErr)
	}
	return key, publicResultURL(cfg, key), nil
}

func resultStorageKey(cfg config, rawURL string) (string, error) {
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return "", err
	}
	escaped := strings.TrimPrefix(parsed.EscapedPath(), "/")
	firstSlash := strings.IndexByte(escaped, '/')
	if firstSlash < 0 || firstSlash == len(escaped)-1 {
		return "", errors.New("invalid signed Imagor path")
	}
	processingPath := escaped[firstSlash+1:]
	sum := sha1.Sum([]byte(processingPath))
	hash := hex.EncodeToString(sum[:])
	logicalKey := hash[:2] + "/" + hash[2:4] + "/" + hash[4:]
	if cfg.resultBaseDir == "" {
		return logicalKey, nil
	}
	return path.Join(cfg.resultBaseDir, logicalKey), nil
}

func rewriteImagorURL(localBase, rawURL string) (string, error) {
	source, err := url.Parse(rawURL)
	if err != nil {
		return "", err
	}
	local, err := url.Parse(localBase)
	if err != nil {
		return "", err
	}
	source.Scheme = local.Scheme
	source.Host = local.Host
	if local.Path != "" && local.Path != "/" {
		source.Path = strings.TrimRight(local.Path, "/") + "/" + strings.TrimLeft(source.Path, "/")
		source.RawPath = ""
	}
	return source.String(), nil
}

func publicResultURL(cfg config, key string) string {
	if cfg.resultPublicURL == "" {
		return ""
	}
	return cfg.resultPublicURL + "/" + escapeKey(key)
}

func deleteResultObjects(cfg config, keys, publicURLs []string) error {
	seen := map[string]struct{}{}
	for _, key := range keys {
		key = strings.Trim(strings.TrimSpace(key), "/")
		if key == "" {
			continue
		}
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		if err := s3Request(cfg, http.MethodDelete, key); err != nil {
			return err
		}
	}
	if err := purgeCloudflare(cfg, publicURLs); err != nil {
		return err
	}
	return nil
}

func s3Request(cfg config, method, key string) error {
	escapedPath := "/" + url.PathEscape(cfg.resultBucket) + "/" + escapeKey(key)
	requestURL := cfg.resultEndpoint + escapedPath
	req, err := http.NewRequest(method, requestURL, nil)
	if err != nil {
		return err
	}
	now := time.Now().UTC()
	amzDate := now.Format("20060102T150405Z")
	dateStamp := now.Format("20060102")
	emptyHash := sha256.Sum256(nil)
	payloadHash := hex.EncodeToString(emptyHash[:])
	host := req.URL.Host

	canonicalHeaders := "host:" + host + "\n" +
		"x-amz-content-sha256:" + payloadHash + "\n" +
		"x-amz-date:" + amzDate + "\n"
	signedHeaders := "host;x-amz-content-sha256;x-amz-date"
	canonicalRequest := method + "\n" + escapedPath + "\n\n" +
		canonicalHeaders + "\n" + signedHeaders + "\n" + payloadHash
	requestHash := sha256.Sum256([]byte(canonicalRequest))
	scope := dateStamp + "/" + cfg.resultRegion + "/s3/aws4_request"
	stringToSign := "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" +
		hex.EncodeToString(requestHash[:])

	kDate := hmacSHA256([]byte("AWS4"+cfg.secretKey), dateStamp)
	kRegion := hmacSHA256(kDate, cfg.resultRegion)
	kService := hmacSHA256(kRegion, "s3")
	kSigning := hmacSHA256(kService, "aws4_request")
	signature := hex.EncodeToString(hmacSHA256(kSigning, stringToSign))
	authorization := "AWS4-HMAC-SHA256 Credential=" + cfg.accessKey + "/" + scope +
		", SignedHeaders=" + signedHeaders + ", Signature=" + signature

	req.Header.Set("x-amz-content-sha256", payloadHash)
	req.Header.Set("x-amz-date", amzDate)
	req.Header.Set("Authorization", authorization)

	client := &http.Client{Timeout: 20 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		_, _ = io.Copy(io.Discard, resp.Body)
		return nil
	}
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	return fmt.Errorf("%s %s bucket=%s key=%s returned HTTP %d: %s", cfg.provider, method, cfg.resultBucket, key, resp.StatusCode, strings.TrimSpace(string(data)))
}

func purgeCloudflare(cfg config, publicURLs []string) error {
	if cfg.cloudflareZone == "" || cfg.cloudflareToken == "" || len(publicURLs) == 0 {
		return nil
	}
	unique := make([]string, 0, len(publicURLs))
	seen := map[string]struct{}{}
	for _, item := range publicURLs {
		item = strings.TrimSpace(item)
		if item == "" {
			continue
		}
		if _, ok := seen[item]; ok {
			continue
		}
		seen[item] = struct{}{}
		unique = append(unique, item)
	}

	for start := 0; start < len(unique); start += 30 {
		end := start + 30
		if end > len(unique) {
			end = len(unique)
		}
		payload, _ := json.Marshal(map[string]any{"files": unique[start:end]})
		apiURL := "https://api.cloudflare.com/client/v4/zones/" +
			url.PathEscape(cfg.cloudflareZone) + "/purge_cache"
		req, err := http.NewRequest(http.MethodPost, apiURL, bytes.NewReader(payload))
		if err != nil {
			return err
		}
		req.Header.Set("Authorization", "Bearer "+cfg.cloudflareToken)
		req.Header.Set("Content-Type", "application/json")
		client := &http.Client{Timeout: 15 * time.Second}
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		_, _ = io.Copy(io.Discard, resp.Body)
		resp.Body.Close()
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return fmt.Errorf("Cloudflare purge returned HTTP %d", resp.StatusCode)
		}
	}
	return nil
}

func postJSON(cfg config, endpoint string, payload any, out any) error {
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	// AirPix may normalize a JPEG during claim. Leave Gallerista and all
	// other requests on their existing timeout.
	timeout := 20 * time.Second
	if cfg.secondaryBackendURL != "" && cfg.backendURL == cfg.secondaryBackendURL && endpoint == "/internal/imagor-cache/claim" {
		timeout = 90 * time.Second
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(
		ctx,
		http.MethodPost,
		cfg.backendURL+endpoint,
		bytes.NewReader(body),
	)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-imagor-worker-secret", cfg.secret)
	client := &http.Client{Timeout: timeout}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("backend %s%s request failed: %w", cfg.backendURL, endpoint, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("backend %s%s returned HTTP %d: %s", cfg.backendURL, endpoint, resp.StatusCode, strings.TrimSpace(string(data)))
	}
	if out == nil || len(data) == 0 {
		return nil
	}
	return json.Unmarshal(data, out)
}

func escapeKey(key string) string {
	parts := strings.Split(strings.Trim(key, "/"), "/")
	for i := range parts {
		parts[i] = url.PathEscape(parts[i])
	}
	return strings.Join(parts, "/")
}

func mapValues(values map[string]string) []string {
	out := make([]string, 0, len(values))
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			out = append(out, value)
		}
	}
	return out
}

func hmacSHA256(key []byte, value string) []byte {
	mac := hmac.New(sha256.New, key)
	_, _ = mac.Write([]byte(value))
	return mac.Sum(nil)
}

func env(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func envBool(key string, fallback bool) bool {
	raw := strings.ToLower(strings.TrimSpace(os.Getenv(key)))
	if raw == "" {
		return fallback
	}
	switch raw {
	case "1", "true", "yes", "on":
		return true
	case "0", "false", "no", "off":
		return false
	default:
		return fallback
	}
}

func envDuration(key string, fallback time.Duration) time.Duration {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	value, err := time.ParseDuration(raw)
	if err != nil {
		workerLogf("invalid %s=%q, using %s", key, raw, fallback)
		return fallback
	}
	return value
}

func envInt(key string, fallback int) int {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	value, err := strconv.Atoi(raw)
	if err != nil {
		workerLogf("invalid %s=%q, using %d", key, raw, fallback)
		return fallback
	}
	return value
}

func workerLogf(format string, args ...any) {
	if !workerLogEnabled {
		return
	}
	log.Printf(format, args...)
}

// Cache failures are always visible, even when verbose worker logging is off.
func workerErrorf(format string, args ...any) {
	log.Printf("imagor cache error: "+format, args...)
}

func tracef(cfg config, format string, args ...any) {
	if !cfg.logEnabled {
		return
	}
	workerLogf("imagor cache debug: "+format, args...)
}
