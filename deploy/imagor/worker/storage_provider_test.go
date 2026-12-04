package main

import "testing"

func TestResolveStorageProviderSettings(t *testing.T) {
	tests := []struct {
		name          string
		provider      string
		loader        string
		result        string
		loaderRegion  string
		resultRegion  string
		loaderBucket  string
		resultBucket  string
		loaderKey     string
		resultKey     string
		wantProvider  string
		wantRegion    string
		wantErrorText string
	}{
		{
			name:         "legacy R2 default",
			loader:       "https://account.eu.r2.cloudflarestorage.com",
			result:       "https://account.eu.r2.cloudflarestorage.com",
			wantProvider: "r2",
			wantRegion:   "auto",
		},
		{
			name:         "generic S3",
			provider:     "s3",
			loader:       "https://s3.eu-west-1.amazonaws.com",
			result:       "https://s3.eu-west-1.amazonaws.com",
			loaderRegion: "eu-west-1",
			resultRegion: "eu-west-1",
			wantProvider: "s3",
			wantRegion:   "eu-west-1",
		},
		{
			name:         "Bunny separate originals and cache zones",
			provider:     "bunny",
			loader:       "https://de-s3.storage.bunnycdn.com",
			result:       "https://de-s3.storage.bunnycdn.com",
			loaderRegion: "de",
			resultRegion: "de",
			loaderBucket: "gallerista-originals",
			resultBucket: "gallerista-cache",
			loaderKey:    "gallerista-originals",
			resultKey:   "gallerista-cache",
			wantProvider: "bunny",
			wantRegion:   "de",
		},
		{
			name:          "rejects mismatched Bunny zones",
			provider:      "bunny",
			loader:        "https://de-s3.storage.bunnycdn.com",
			result:        "https://uk-s3.storage.bunnycdn.com",
			loaderBucket:  "originals",
			resultBucket:  "cache",
			loaderKey:     "originals",
			resultKey:     "cache",
			wantErrorText: "same region",
		},
		{
			name:          "rejects a shared originals and cache zone",
			provider:      "bunny",
			loader:        "https://de-s3.storage.bunnycdn.com",
			result:        "https://de-s3.storage.bunnycdn",
			loaderRegion:  "de",
			resultRegion:  "de",
			loaderBucket:  "gallarist",
			resultBucket:  "gallarist",
			loaderKey:     "gallarist",
			resultKey:     "gallarist",
			wantErrorText: "separate storage zones",
		},
		{
			name:          "rejects Bunny key ID that does not match zone name",
			provider:      "bunny",
			loader:        "https://de-s3.storage.bunnycdn.com",
			result:        "https://de-s3.storage.bunnycdn.com",
			loaderBucket:  "gallerista-originals",
			resultBucket:  "gallerista-cache",
			loaderKey:     "account-key",
			resultKey:     "gallerista-cache",
			wantErrorText: "must equal S3_LOADER_BUCKET",
		},
		{
			name:          "requires explicit AWS S3 regions",
			provider:      "s3",
			loader:        "https://s3.eu-west-1.amazonaws.com",
			result:        "https://s3.eu-west-1.amazonaws.com",
			wantErrorText: "AWS_LOADER_REGION must be set",
		},
		{
			name:          "does not allow R2 endpoints through generic S3 mode",
			provider:      "s3",
			loader:        "https://account.r2.cloudflarestorage.com",
			result:        "https://account.r2.cloudflarestorage.com",
			wantErrorText: "Cloudflare R2 endpoints require STORAGE_PROVIDER=r2",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, err := resolveStorageProviderSettings(
				test.provider,
				test.loader,
				test.result,
				test.loaderRegion,
				test.resultRegion,
				test.loaderBucket,
				test.resultBucket,
				test.loaderKey,
				test.resultKey,
			)
			if test.wantErrorText != "" {
				if err == nil || !containsText(err.Error(), test.wantErrorText) {
					t.Fatalf("expected error containing %q, got settings=%+v err=%v", test.wantErrorText, got, err)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got.provider != test.wantProvider {
				t.Fatalf("provider = %q, want %q", got.provider, test.wantProvider)
			}
			if got.loaderRegion != test.wantRegion || got.resultRegion != test.wantRegion {
				t.Fatalf("regions = %q/%q, want %q", got.loaderRegion, got.resultRegion, test.wantRegion)
			}
		})
	}
}

func containsText(value, part string) bool {
	if len(part) == 0 {
		return true
	}
	for index := 0; index+len(part) <= len(value); index++ {
		if value[index:index+len(part)] == part {
			return true
		}
	}
	return false
}
