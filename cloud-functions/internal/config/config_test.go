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

func TestLoadTencentCaptchaEndpoint(t *testing.T) {
	t.Setenv("TENCENTCLOUD_CAPTCHA_ENDPOINT", " captcha.intl.tencentcloudapi.com ")
	if got := Load().TencentCaptchaEndpoint; got != "captcha.intl.tencentcloudapi.com" {
		t.Errorf("TencentCaptchaEndpoint = %q, want international endpoint", got)
	}
}
