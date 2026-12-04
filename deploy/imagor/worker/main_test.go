package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"sync/atomic"
	"testing"
)

func TestResultStorageKeyMatchesImagorDigest(t *testing.T) {
	cfg := config{}
	got, err := resultStorageKey(cfg, "https://img.example.com/abcdefghijklmnopq/200x200/abc")
	if err != nil {
		t.Fatal(err)
	}
	want := "30/fd/be2aa5086e0f0c50ea72dd3859a10d8071ad"
	if got != want {
		t.Fatalf("result key mismatch: got %q want %q", got, want)
	}
}

func TestResultStorageKeyAddsBaseDir(t *testing.T) {
	cfg := config{resultBaseDir: "processed-v1"}
	got, err := resultStorageKey(cfg, "https://img.example.com/abcdefghijklmnopq/200x200/abc")
	if err != nil {
		t.Fatal(err)
	}
	want := "processed-v1/30/fd/be2aa5086e0f0c50ea72dd3859a10d8071ad"
	if got != want {
		t.Fatalf("result key mismatch: got %q want %q", got, want)
	}
}

func TestBunnyOriginalStoragePublicURLIsNotUsedForProcessedCache(t *testing.T) {
	t.Setenv("STORAGE_PROVIDER", "bunny")
	t.Setenv("BACKEND_INTERNAL_URL", "http://backend:4000")
	t.Setenv("IMAGOR_SECRET", "x1")
	t.Setenv("S3_LOADER_BUCKET", "gallerista-originals")
	t.Setenv("S3_LOADER_ENDPOINT", "https://de-s3.storage.bunnycdn.com")
	t.Setenv("AWS_LOADER_REGION", "de")
	t.Setenv("AWS_LOADER_ACCESS_KEY_ID", "gallerista-originals")
	t.Setenv("AWS_LOADER_SECRET_ACCESS_KEY", "x2")
	t.Setenv("S3_RESULT_STORAGE_BUCKET", "gallerista-cache")
	t.Setenv("S3_RESULT_STORAGE_ENDPOINT", "https://de-s3.storage.bunnycdn.com")
	t.Setenv("S3_RESULT_STORAGE_BASE_DIR", "processed-v1")
	t.Setenv("AWS_RESULT_STORAGE_REGION", "de")
	t.Setenv("AWS_RESULT_STORAGE_ACCESS_KEY_ID", "gallerista-cache")
	t.Setenv("AWS_RESULT_STORAGE_SECRET_ACCESS_KEY", "x3")
	t.Setenv("S3_RESULT_STORAGE_PUBLIC_URL", "")
	t.Setenv("STORAGE_PUBLIC_URL", "https://gallerista-cache.b-cdn.net")

	cfg, err := loadConfig()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.resultPublicURL != "" {
		t.Fatalf("Bunny original Pull Zone must not be used for processed cache: %q", cfg.resultPublicURL)
	}
	if got := publicResultURL(cfg, "processed-v1/ab/cd/photo.avif"); got != "" {
		t.Fatalf("unexpected public processed-cache URL: %q", got)
	}
}

func TestSharedBackendSchedulingPreservesLegacyAndSecret(t *testing.T) {
	var cursor atomic.Uint64
	primary := config{backendURL: "http://pixieset:4000", secondaryBackendURL: "http://piuphoto:4000", secret: "shared-secret"}
	first, second, third := nextBackend(primary, &cursor), nextBackend(primary, &cursor), nextBackend(primary, &cursor)
	if first.backendURL != primary.backendURL || second.backendURL != primary.secondaryBackendURL || third.backendURL != primary.backendURL {
		t.Fatal("unexpected backend scheduling")
	}
	if first.secret != primary.secret || second.secret != primary.secret || third.secret != primary.secret {
		t.Fatal("both backends must use the existing IMAGOR_SECRET")
	}
	primary.secondaryBackendURL = ""
	if nextBackend(primary, &cursor).backendURL != primary.backendURL {
		t.Fatal("legacy single backend changed")
	}
}

func TestBunnyRouterUsesSeparatePiuPhotoZoneCredentials(t *testing.T) {
	t.Setenv("STORAGE_PROVIDER", "bunny")
	t.Setenv("S3_LOADER_BUCKET", "gallerista-originals")
	t.Setenv("S3_LOADER_ENDPOINT", "https://de-s3.storage.bunnycdn.com")
	t.Setenv("AWS_LOADER_REGION", "de")
	t.Setenv("AWS_LOADER_ACCESS_KEY_ID", "gallerista-originals")
	t.Setenv("AWS_LOADER_SECRET_ACCESS_KEY", "originals-read-only")
	t.Setenv("PIUPHOTO_S3_LOADER_BUCKET", "airpix")
	t.Setenv("PIUPHOTO_S3_LOADER_ENDPOINT", "https://de-s3.storage.bunnycdn.com")
	t.Setenv("PIUPHOTO_AWS_LOADER_REGION", "de")
	t.Setenv("PIUPHOTO_AWS_LOADER_ACCESS_KEY_ID", "airpix")
	t.Setenv("PIUPHOTO_AWS_LOADER_SECRET_ACCESS_KEY", "airpix-read-only")

	file := filepath.Join(t.TempDir(), "routing.yaml")
	if err := writeRouterConfig(file); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	var cfg struct {
		Default map[string]string `json:"default_bucket"`
		Rules []struct {
			Bucket map[string]string `json:"bucket"`
		} `json:"rules"`
	}
	if err := json.Unmarshal(data, &cfg); err != nil {
		t.Fatal(err)
	}
	if cfg.Default["name"] != "gallerista-originals" ||
		len(cfg.Rules) != 1 ||
		cfg.Rules[0].Bucket["name"] != "airpix" ||
		cfg.Rules[0].Bucket["access_key_id"] != "airpix" ||
		cfg.Rules[0].Bucket["secret_access_key"] != "airpix-read-only" {
		t.Fatal("Bunny PiuPhoto route must use its own zone-specific credentials")
	}
}

func TestRouterConfigKeepsLegacyBucketAndRoutesPiuphoto(t *testing.T) {
	t.Setenv("STORAGE_PROVIDER", "r2")
	t.Setenv("S3_LOADER_BUCKET", "pixieset-originals")
	t.Setenv("S3_LOADER_ENDPOINT", "https://primary.example")
	t.Setenv("AWS_LOADER_ACCESS_KEY_ID", "test-primary")
	t.Setenv("AWS_LOADER_SECRET_ACCESS_KEY", "test-primary-secret")
	// Only the existing loader settings are needed, even for the second bucket.
	file := filepath.Join(t.TempDir(), "routing.yaml")
	if err := writeRouterConfig(file); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	var cfg struct {
		Pattern string            `json:"routing_pattern"`
		Default map[string]string `json:"default_bucket"`
		Rules   []struct {
			Match  string            `json:"match"`
			Bucket map[string]string `json:"bucket"`
		} `json:"rules"`
	}
	if err := json.Unmarshal(data, &cfg); err != nil {
		t.Fatal(err)
	}
	if cfg.Default["name"] != "pixieset-originals" || cfg.Default["endpoint"] != "https://primary.example" || len(cfg.Rules) != 1 || cfg.Rules[0].Match != "piuphoto" || cfg.Rules[0].Bucket["name"] != "airpix" || cfg.Rules[0].Bucket["endpoint"] != cfg.Default["endpoint"] {
		t.Fatal("incorrect multi-bucket routing")
	}
	for _, key := range []string{"region", "endpoint", "access_key_id", "secret_access_key"} {
		if cfg.Rules[0].Bucket[key] != cfg.Default[key] {
			t.Fatalf("AirPix must reuse existing loader %s", key)
		}
	}
	pattern := regexp.MustCompile(cfg.Pattern)
	if pattern.MatchString("originals/old.jpg") || !pattern.MatchString("piuphoto/new.jpg") {
		t.Fatal("route must preserve old paths and match the PiuPhoto prefix")
	}
}
