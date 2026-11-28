package config

import "testing"

func TestLoadCaptchaEnabled(t *testing.T) {
	for _, tc := range []struct {
		name     string
		value    string
		provider string
		want     bool
	}{
		{name: "case insensitive", value: " TRUE ", want: true},
		{name: "one", value: "1", want: true},
		{name: "explicit off", value: "false", provider: "tencent", want: false},
		{name: "provider default", value: " ", provider: " tencent ", want: true},
		{name: "off by default", provider: " ", want: false},
		{name: "unknown value", value: "unknown", provider: "tencent", want: false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("CAPTCHA_ENABLED", tc.value)
			t.Setenv("CAPTCHA_TYPE", tc.provider)
			if got := Load().CaptchaEnabled; got != tc.want {
				t.Errorf("CaptchaEnabled = %t, want %t", got, tc.want)
			}
		})
	}
}

func TestLoadTencentCaptchaAppID(t *testing.T) {
	t.Setenv("AI_CAPTCHA_APP_ID", " 12345 ")
	t.Setenv("CAPTCHA_APP_ID", " ")
	if got := Load().TencentCaptchaAppID; got != "12345" {
		t.Errorf("TencentCaptchaAppID = %q, want legacy value", got)
	}

	t.Setenv("CAPTCHA_APP_ID", " 67890 ")
	if got := Load().TencentCaptchaAppID; got != "67890" {
		t.Errorf("TencentCaptchaAppID = %q, want primary value", got)
	}
}

func TestLoadTencentCaptchaRuntimeConfig(t *testing.T) {
	t.Setenv("TENCENTCLOUD_SECRET_ID", "legacy-id")
	t.Setenv("TENCENTCLOUD_SECRET_KEY", "legacy-key")
	t.Setenv("TENCENTCLOUD_CAPTCHA_ENDPOINT", "captcha.tencentcloudapi.com")
	t.Setenv("CAPTCHA_TENCENT_SECRET_ID", "")
	t.Setenv("CAPTCHA_TENCENT_SECRET_KEY", "")
	t.Setenv("CAPTCHA_TENCENT_ENDPOINT", "")
	legacy := Load()
	if legacy.TencentSecretID != "legacy-id" || legacy.TencentSecretKey != "legacy-key" ||
		legacy.TencentCaptchaEndpoint != "captcha.tencentcloudapi.com" {
		t.Fatal("legacy Tencent CAPTCHA configuration was not loaded")
	}

	t.Setenv("CAPTCHA_TENCENT_SECRET_ID", " runtime-id ")
	partial := Load()
	if partial.TencentSecretID != "runtime-id" || partial.TencentSecretKey != "" {
		t.Fatal("an incomplete runtime key pair must not be mixed with legacy credentials")
	}

	t.Setenv("CAPTCHA_TENCENT_SECRET_KEY", " runtime-key ")
	t.Setenv("CAPTCHA_TENCENT_ENDPOINT", " captcha.intl.tencentcloudapi.com ")
	configured := Load()
	if configured.TencentSecretID != "runtime-id" || configured.TencentSecretKey != "runtime-key" ||
		configured.TencentCaptchaEndpoint != "captcha.intl.tencentcloudapi.com" {
		t.Fatal("EdgeOne Tencent CAPTCHA configuration was not loaded")
	}
}
