package admin

import (
	"errors"
	"strings"
	"testing"
)

func TestDetectImageContentType(t *testing.T) {
	cases := []struct {
		name string
		data []byte
		want string
	}{
		{"png", []byte("\x89PNG\r\n\x1a\nrest of file"), "image/png"},
		{"jpeg", []byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10}, "image/jpeg"},
		{"webp", append([]byte("RIFF\x00\x00\x00\x00WEBP"), []byte("VP8 ")...), "image/webp"},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, err := detectImageContentType(c.data)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got != c.want {
				t.Fatalf("got %q, want %q", got, c.want)
			}
		})
	}
}

func TestDetectImageContentTypeRejectsUnknownData(t *testing.T) {
	_, err := detectImageContentType([]byte("not an image"))
	if !errors.Is(err, ErrUnsupportedImageType) {
		t.Fatalf("expected ErrUnsupportedImageType, got %v", err)
	}
}

func TestDetectImageContentTypeRejectsEmptyData(t *testing.T) {
	_, err := detectImageContentType(nil)
	if !errors.Is(err, ErrUnsupportedImageType) {
		t.Fatalf("expected ErrUnsupportedImageType, got %v", err)
	}
}

func TestGenerateMapImageKeyUsesExtensionForContentType(t *testing.T) {
	cases := map[string]string{
		"image/png":  ".png",
		"image/jpeg": ".jpg",
		"image/webp": ".webp",
	}

	for contentType, ext := range cases {
		key, err := generateMapImageKey(42, contentType)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if !strings.HasPrefix(key, "maps/42-") {
			t.Fatalf("expected key to start with maps/42-, got %s", key)
		}
		if !strings.HasSuffix(key, ext) {
			t.Fatalf("expected key to end with %s, got %s", ext, key)
		}
	}
}

func TestGenerateMapImageKeyIsUnpredictable(t *testing.T) {
	first, err := generateMapImageKey(1, "image/png")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	second, err := generateMapImageKey(1, "image/png")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if first == second {
		t.Fatalf("expected two generated keys to differ, both were %s", first)
	}
}
