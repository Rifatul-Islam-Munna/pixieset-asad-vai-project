package main

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"
)

type storageProviderSettings struct {
	provider     string
	loaderRegion string
	resultRegion string
}

var bunnyEndpointPattern = regexp.MustCompile(`^([a-z0-9]+)-s3\.storage\.bunnycdn\.com$`)

func endpointHostname(raw string) (string, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme == "" || parsed.Hostname() == "" {
		return "", fmt.Errorf("invalid S3 endpoint %q", raw)
	}
	return strings.ToLower(parsed.Hostname()), nil
}

func resolveStorageProviderSettings(
	rawProvider string,
	loaderEndpoint string,
	resultEndpoint string,
	loaderRegion string,
	resultRegion string,
	loaderBucket string,
	resultBucket string,
	loaderAccessKey string,
	resultAccessKey string,
) (storageProviderSettings, error) {
	provider := strings.ToLower(strings.TrimSpace(rawProvider))
	if provider == "" {
		provider = "r2"
	}
	loaderHost, err := endpointHostname(loaderEndpoint)
	if err != nil {
		return storageProviderSettings{}, fmt.Errorf("S3_LOADER_ENDPOINT: %w", err)
	}
	resultHost, err := endpointHostname(resultEndpoint)
	if err != nil {
		return storageProviderSettings{}, fmt.Errorf("S3_RESULT_STORAGE_ENDPOINT: %w", err)
	}
	loaderRegion = strings.TrimSpace(loaderRegion)
	resultRegion = strings.TrimSpace(resultRegion)

	switch provider {
	case "r2":
		if !strings.HasSuffix(loaderHost, ".r2.cloudflarestorage.com") ||
			!strings.HasSuffix(resultHost, ".r2.cloudflarestorage.com") {
			return storageProviderSettings{}, fmt.Errorf("STORAGE_PROVIDER=r2 requires Cloudflare R2 endpoints for both Imagor loader and result storage")
		}
		if loaderRegion != "" && loaderRegion != "auto" {
			return storageProviderSettings{}, fmt.Errorf("AWS_LOADER_REGION must be auto for Cloudflare R2")
		}
		if resultRegion != "" && resultRegion != "auto" {
			return storageProviderSettings{}, fmt.Errorf("AWS_RESULT_STORAGE_REGION must be auto for Cloudflare R2")
		}
		return storageProviderSettings{provider: provider, loaderRegion: "auto", resultRegion: "auto"}, nil

	case "s3":
		if strings.HasSuffix(loaderHost, ".r2.cloudflarestorage.com") ||
			strings.HasSuffix(resultHost, ".r2.cloudflarestorage.com") {
			return storageProviderSettings{}, fmt.Errorf("Cloudflare R2 endpoints require STORAGE_PROVIDER=r2")
		}
		if bunnyEndpointPattern.MatchString(loaderHost) || bunnyEndpointPattern.MatchString(resultHost) {
			return storageProviderSettings{}, fmt.Errorf("Bunny Storage endpoints require STORAGE_PROVIDER=bunny")
		}
		if loaderRegion == "" || loaderRegion == "auto" {
			return storageProviderSettings{}, fmt.Errorf("AWS_LOADER_REGION must be set to the S3 source bucket region")
		}
		if resultRegion == "" || resultRegion == "auto" {
			return storageProviderSettings{}, fmt.Errorf("AWS_RESULT_STORAGE_REGION must be set to the S3 result bucket region")
		}
		return storageProviderSettings{provider: provider, loaderRegion: loaderRegion, resultRegion: resultRegion}, nil

	case "bunny":
		loaderMatch := bunnyEndpointPattern.FindStringSubmatch(loaderHost)
		resultMatch := bunnyEndpointPattern.FindStringSubmatch(resultHost)
		if len(loaderMatch) != 2 || len(resultMatch) != 2 {
			return storageProviderSettings{}, fmt.Errorf("STORAGE_PROVIDER=bunny requires regional Bunny S3 endpoints such as https://de-s3.storage.bunnycdn.com")
		}
		region := loaderMatch[1]
		if resultMatch[1] != region {
			return storageProviderSettings{}, fmt.Errorf("Bunny loader and result zones must use the same region (loader=%s result=%s)", region, resultMatch[1])
		}
		if loaderRegion != "" && loaderRegion != region {
			return storageProviderSettings{}, fmt.Errorf("AWS_LOADER_REGION %q does not match Bunny endpoint region %q", loaderRegion, region)
		}
		if resultRegion != "" && resultRegion != region {
			return storageProviderSettings{}, fmt.Errorf("AWS_RESULT_STORAGE_REGION %q does not match Bunny endpoint region %q", resultRegion, region)
		}
		if loaderBucket == "" || loaderAccessKey != loaderBucket {
			return storageProviderSettings{}, fmt.Errorf("for Bunny, AWS_LOADER_ACCESS_KEY_ID must equal S3_LOADER_BUCKET (the storage-zone name)")
		}
		if resultBucket == "" || resultAccessKey != resultBucket {
			return storageProviderSettings{}, fmt.Errorf("for Bunny, AWS_RESULT_STORAGE_ACCESS_KEY_ID must equal S3_RESULT_STORAGE_BUCKET (the storage-zone name)")
		}
		if loaderBucket == resultBucket {
			return storageProviderSettings{}, fmt.Errorf("Bunny originals and processed cache must use separate storage zones; attach STORAGE_PUBLIC_URL's Pull Zone to the cache zone, never the originals zone")
		}
		return storageProviderSettings{provider: provider, loaderRegion: region, resultRegion: region}, nil

	default:
		return storageProviderSettings{}, fmt.Errorf("unsupported STORAGE_PROVIDER %q; use r2, s3, or bunny", provider)
	}
}
