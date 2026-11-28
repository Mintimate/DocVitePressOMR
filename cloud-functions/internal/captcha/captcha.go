// Package captcha 提供多提供商验证码验证服务。
//
// 支持的验证码类型：
//   - cloudflare: Cloudflare Turnstile
//   - tencent:    腾讯云验证码
//   - geetest:    极验验证码
//   - google_v2:  Google reCAPTCHA v2
//   - google_v3:  Google reCAPTCHA v3
//
// 通过环境变量 CAPTCHA_TYPE 选择验证码类型，留空则不启用验证码。
package captcha

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"cloud-functions/internal/config"
)

// ErrUnavailable means the provider could not verify a submitted ticket.
var ErrUnavailable = errors.New("验证码服务暂时不可用，请稍后重试")

// Service 验证码服务
type Service struct {
	cfg     config.Config
	client  *http.Client
	tencent *tencentVerifier
}

// NewService 创建验证码服务实例
func NewService(cfg config.Config) *Service {
	service := &Service{
		cfg: cfg,
		client: &http.Client{
			Timeout: 10 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
	if service.IsEnabled() && cfg.CaptchaType == "tencent" {
		service.tencent = newTencentVerifier(cfg)
	}
	return service
}

// IsEnabled 检查验证码服务是否启用
func (s *Service) IsEnabled() bool {
	return s.cfg.CaptchaEnabled
}

// GetType 获取验证码类型
func (s *Service) GetType() string {
	return s.cfg.CaptchaType
}

// Verify 根据验证码类型进行验证
func (s *Service) Verify(ctx context.Context, params map[string]string) (bool, error) {
	if !s.IsEnabled() {
		return true, nil
	}

	switch s.cfg.CaptchaType {
	case "cloudflare":
		return s.verifyCloudflareTurnstile(ctx, params)
	case "tencent":
		return s.tencent.verify(ctx, params)
	case "geetest":
		return s.verifyGeetest(ctx, params)
	case "google_v2", "google_v3":
		return s.verifyGoogleRecaptcha(ctx, params)
	default:
		return false, ErrUnavailable
	}
}

// ── Cloudflare Turnstile ──────────────────────────────────────────────────────

func (s *Service) verifyCloudflareTurnstile(ctx context.Context, params map[string]string) (bool, error) {
	token := params["token"]
	userIP := params["userIP"]

	if token == "" || len(token) > 2048 {
		return false, nil
	}
	if strings.TrimSpace(s.cfg.CloudflareSecretKey) == "" {
		return false, ErrUnavailable
	}

	data := url.Values{}
	data.Set("secret", s.cfg.CloudflareSecretKey)
	data.Set("response", token)
	if userIP != "" {
		data.Set("remoteip", userIP)
	}

	resp, err := s.postForm(ctx, s.cfg.CloudflareURL, data)
	if err != nil {
		return false, ErrUnavailable
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return false, ErrUnavailable
	}

	const maxResponseBytes = 16 * 1024
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
	if err != nil || len(body) > maxResponseBytes {
		return false, ErrUnavailable
	}
	var result struct {
		Success    *bool    `json:"success"`
		ErrorCodes []string `json:"error-codes"`
	}
	if err := json.Unmarshal(body, &result); err != nil || result.Success == nil {
		return false, ErrUnavailable
	}
	for _, code := range result.ErrorCodes {
		switch code {
		case "missing-input-secret", "invalid-input-secret", "internal-error":
			return false, ErrUnavailable
		}
	}
	return *result.Success, nil
}

// ── 极验验证码 ────────────────────────────────────────────────────────────────

// GeetestResponse 极验响应结构
type GeetestResponse struct {
	Result string `json:"result"`
	Reason string `json:"reason"`
}

func (s *Service) verifyGeetest(ctx context.Context, params map[string]string) (bool, error) {
	lotNumber := params["lotNumber"]
	captchaOutput := params["captchaOutput"]
	passToken := params["passToken"]
	genTime := params["genTime"]

	if lotNumber == "" || captchaOutput == "" || passToken == "" || genTime == "" {
		return false, fmt.Errorf("极验验证码参数不完整")
	}

	data := url.Values{}
	data.Set("lot_number", lotNumber)
	data.Set("captcha_output", captchaOutput)
	data.Set("pass_token", passToken)
	data.Set("gen_time", genTime)
	data.Set("captcha_id", s.cfg.GeetestID)

	resp, err := s.postForm(ctx, s.cfg.GeetestURL, data)
	if err != nil {
		return false, fmt.Errorf("极验验证码验证请求失败: %v", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return false, fmt.Errorf("读取极验响应失败: %v", err)
	}

	var result GeetestResponse
	if err := json.Unmarshal(body, &result); err != nil {
		return false, fmt.Errorf("解析极验响应失败: %v", err)
	}

	if result.Result != "success" {
		return false, fmt.Errorf("极验验证码验证失败: %s", result.Reason)
	}

	return true, nil
}

// ── Google reCAPTCHA ──────────────────────────────────────────────────────────

// GoogleRecaptchaResponse Google reCAPTCHA 响应结构
type GoogleRecaptchaResponse struct {
	Success    bool     `json:"success"`
	Score      float64  `json:"score,omitempty"`
	Action     string   `json:"action,omitempty"`
	ErrorCodes []string `json:"error-codes,omitempty"`
}

func (s *Service) verifyGoogleRecaptcha(ctx context.Context, params map[string]string) (bool, error) {
	token := params["token"]
	userIP := params["userIP"]

	if token == "" {
		return false, fmt.Errorf("Google reCAPTCHA token 不能为空")
	}

	data := url.Values{}
	data.Set("secret", s.cfg.GoogleRecaptchaSecretKey)
	data.Set("response", token)
	if userIP != "" {
		data.Set("remoteip", userIP)
	}

	resp, err := s.postForm(ctx, s.cfg.GoogleRecaptchaURL, data)
	if err != nil {
		return false, fmt.Errorf("Google reCAPTCHA 验证请求失败: %v", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return false, fmt.Errorf("读取 Google reCAPTCHA 响应失败: %v", err)
	}

	var result GoogleRecaptchaResponse
	if err := json.Unmarshal(body, &result); err != nil {
		return false, fmt.Errorf("解析 Google reCAPTCHA 响应失败: %v", err)
	}

	if !result.Success {
		errorMsg := "Google reCAPTCHA 验证失败"
		if len(result.ErrorCodes) > 0 {
			errorMsg += fmt.Sprintf(": %v", result.ErrorCodes)
		}
		return false, fmt.Errorf(errorMsg)
	}

	return true, nil
}

func (s *Service) postForm(ctx context.Context, endpoint string, form url.Values) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	return s.client.Do(req)
}
