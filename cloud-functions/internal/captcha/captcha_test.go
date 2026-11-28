package captcha

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"cloud-functions/internal/config"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return f(request)
}

func TestTencentVerify(t *testing.T) {
	cfg := config.Config{
		CaptchaEnabled:      true,
		CaptchaType:         "tencent",
		TencentCaptchaAppID: "123456789",
		TencentAppSecretKey: "test-app-key",
		TencentSecretID:     "test-signing-id",
		TencentSecretKey:    "test-signing-key",
	}
	params := map[string]string{"ticket": "test-ticket", "randstr": "test-randstr", "userIP": "192.0.2.1"}

	for _, tc := range []struct {
		name        string
		endpoint    string
		response    string
		verified    bool
		unavailable bool
	}{
		{name: "valid", response: `{"Response":{"CaptchaCode":1,"EvilLevel":0}}`, verified: true},
		{name: "valid international", endpoint: "captcha.intl.tencentcloudapi.com", response: `{"Response":{"CaptchaCode":1,"EvilLevel":0}}`, verified: true},
		{name: "expired", response: `{"Response":{"CaptchaCode":8}}`},
		{name: "risky", response: `{"Response":{"CaptchaCode":1,"EvilLevel":100}}`},
		{name: "provider failure", response: `{"Response":{"Error":{"Code":"InternalError","Message":"test-provider-error"}}}`, unavailable: true},
		{name: "missing result", response: `{"Response":{}}`, unavailable: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			settings := cfg
			settings.TencentCaptchaEndpoint = tc.endpoint
			service := NewService(settings)
			if service.tencent == nil {
				t.Fatal("Tencent verifier was not initialized")
			}
			wantHost := tc.endpoint
			if wantHost == "" {
				wantHost = "captcha.tencentcloudapi.com"
			}
			service.tencent.client.WithHttpTransport(roundTripFunc(func(req *http.Request) (*http.Response, error) {
				if req.URL.Scheme != "https" || req.URL.Host != wantHost || req.Method != http.MethodPost {
					t.Errorf("incorrect provider destination: %s %s", req.Method, req.URL)
				}
				if req.Header.Get("X-TC-Action") != "DescribeCaptchaResult" || req.Header.Get("X-TC-Version") != "2019-07-22" {
					t.Error("incorrect Tencent API action or version")
				}
				if !strings.HasPrefix(req.Header.Get("Authorization"), "TC3-HMAC-SHA256 ") {
					t.Error("Tencent request was not signed")
				}
				var payload struct {
					CaptchaType, CaptchaAppId             uint64
					Ticket, Randstr, UserIp, AppSecretKey string
				}
				if err := json.NewDecoder(req.Body).Decode(&payload); err != nil ||
					payload.CaptchaType != 9 || payload.CaptchaAppId != 123456789 ||
					payload.Ticket != params["ticket"] || payload.Randstr != params["randstr"] ||
					payload.UserIp != params["userIP"] || payload.AppSecretKey != "test-app-key" {
					t.Error("Tencent request did not contain the expected CAPTCHA data")
				}
				return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(tc.response))}, nil
			}))

			var wantErr error
			if tc.unavailable {
				wantErr = ErrUnavailable
			}
			verified, err := service.Verify(context.Background(), params)
			if verified != tc.verified || !errors.Is(err, wantErr) {
				t.Fatalf("Verify = (%t, %v), want (%t, %v)", verified, err, tc.verified, wantErr)
			}
		})
	}
}

func TestTencentWithoutCredentialsFailsClosed(t *testing.T) {
	service := NewService(config.Config{CaptchaEnabled: true, CaptchaType: "tencent"})
	verified, err := service.Verify(context.Background(), map[string]string{
		"ticket": "test-ticket", "randstr": "test-randstr", "userIP": "192.0.2.1",
	})
	if verified || !errors.Is(err, ErrUnavailable) {
		t.Fatalf("Verify without credentials = (%t, %v)", verified, err)
	}
}

func TestTencentUnsupportedEndpointFailsClosed(t *testing.T) {
	service := NewService(config.Config{
		CaptchaEnabled:         true,
		CaptchaType:            "tencent",
		TencentCaptchaAppID:    "123456789",
		TencentAppSecretKey:    "test-app-key",
		TencentSecretID:        "test-signing-id",
		TencentSecretKey:       "test-signing-key",
		TencentCaptchaEndpoint: "captcha.example.invalid",
	})
	if service.tencent != nil {
		t.Fatal("Tencent verifier accepted an unsupported endpoint")
	}
	verified, err := service.Verify(context.Background(), map[string]string{
		"ticket": "test-ticket", "randstr": "test-randstr", "userIP": "192.0.2.1",
	})
	if verified || !errors.Is(err, ErrUnavailable) {
		t.Fatalf("Verify with an unsupported endpoint = (%t, %v)", verified, err)
	}
}

func TestCloudflareVerify(t *testing.T) {
	service := NewService(config.Config{
		CaptchaEnabled:      true,
		CaptchaType:         "cloudflare",
		CloudflareURL:       "https://captcha.example/siteverify",
		CloudflareSecretKey: "test-secret",
	})
	for _, tc := range []struct {
		name        string
		token       string
		response    string
		status      int
		verified    bool
		unavailable bool
	}{
		{name: "valid", token: "test-token", response: `{"success":true}`, status: http.StatusOK, verified: true},
		{name: "synthetic token rejected by provider", token: "cf_fallback_test", response: `{"success":false,"error-codes":["invalid-input-response"]}`, status: http.StatusOK},
		{name: "provider credentials rejected", token: "test-token", response: `{"success":false,"error-codes":["invalid-input-secret"]}`, status: http.StatusOK, unavailable: true},
		{name: "non-success status", token: "test-token", response: `{"success":true}`, status: http.StatusServiceUnavailable, unavailable: true},
		{name: "malformed response", token: "test-token", response: "<html>", status: http.StatusOK, unavailable: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			called := false
			service.client.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
				called = true
				if err := req.ParseForm(); err != nil ||
					req.Form.Get("response") != tc.token ||
					req.Form.Get("secret") != "test-secret" ||
					req.Form.Get("remoteip") != "192.0.2.1" {
					t.Error("Cloudflare request did not contain the expected Siteverify data")
				}
				return &http.Response{StatusCode: tc.status, Body: io.NopCloser(strings.NewReader(tc.response))}, nil
			})
			var wantErr error
			if tc.unavailable {
				wantErr = ErrUnavailable
			}
			verified, err := service.Verify(context.Background(), map[string]string{"token": tc.token, "userIP": "192.0.2.1"})
			if !called || verified != tc.verified || !errors.Is(err, wantErr) {
				t.Fatalf("Verify = (%t, %v), called=%t, want (%t, %v)", verified, err, called, tc.verified, wantErr)
			}
		})
	}
}
