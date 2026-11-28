// Package middleware 提供 Gin 中间件，包括验证码验证。
//
// 验证码中间件支持 session token 机制：
// 验证码通过后生成带签名的 session token，后续请求（如 MCP Function Calling 多轮调用）
// 可携带此 token 跳过验证码，避免重复弹出。
package middleware

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"cloud-functions/internal/captcha"
)

// sessionTokenSecret 用于签名 session token 的密钥（每次服务重启后旧 token 自动失效）
var sessionTokenSecret = generateSessionSecret()

// sessionTokenExpiry session token 有效期（5 分钟）
const sessionTokenExpiry = 5 * time.Minute

func generateSessionSecret() []byte {
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		panic("无法生成验证码会话签名密钥")
	}
	return secret
}

// CaptchaMiddleware 验证码中间件
type CaptchaMiddleware struct {
	service *captcha.Service
}

// NewCaptchaMiddleware 创建验证码中间件实例
func NewCaptchaMiddleware(service *captcha.Service) *CaptchaMiddleware {
	return &CaptchaMiddleware{service: service}
}

// VerifyCaptcha 验证码验证中间件
func (m *CaptchaMiddleware) VerifyCaptcha() gin.HandlerFunc {
	return func(c *gin.Context) {
		// 如果验证码服务未启用，跳过验证
		if !m.service.IsEnabled() {
			c.Next()
			return
		}

		// 优先检查 session token（用于 MCP 多轮调用场景）
		sessionToken := c.GetHeader("X-Session-Token")
		if sessionToken != "" {
			if m.verifySessionToken(sessionToken, c.ClientIP()) {
				c.Next()
				return
			}
		}

		// 验证验证码
		if err := m.verifyCaptcha(c); err != nil {
			status, code, message := http.StatusBadRequest, "captcha_required", err.Error()
			if errors.Is(err, captcha.ErrUnavailable) {
				status, code, message = http.StatusServiceUnavailable, "captcha_unavailable", captcha.ErrUnavailable.Error()
			}
			c.AbortWithStatusJSON(status, gin.H{
				"success": false,
				"code":    code,
				"message": message,
			})
			return
		}

		// 验证码通过后，生成 session token 返回给前端
		token := m.generateSessionToken(c.ClientIP())
		c.Header("X-Session-Token", token)

		c.Next()
	}
}

// generateSessionToken 生成带签名的 session token
// 格式: {clientIP}|{expireTimestamp}|{signature}
func (m *CaptchaMiddleware) generateSessionToken(clientIP string) string {
	expireAt := time.Now().Add(sessionTokenExpiry).Unix()
	payload := fmt.Sprintf("%s|%d", clientIP, expireAt)

	h := hmac.New(sha256.New, sessionTokenSecret)
	h.Write([]byte(payload))
	signature := hex.EncodeToString(h.Sum(nil))

	return fmt.Sprintf("%s|%s", payload, signature)
}

// verifySessionToken 验证 session token 的有效性
func (m *CaptchaMiddleware) verifySessionToken(token string, clientIP string) bool {
	parts := strings.SplitN(token, "|", 3)
	if len(parts) != 3 {
		return false
	}

	tokenIP := parts[0]
	expireStr := parts[1]
	signature := parts[2]

	// 验证 IP 是否匹配
	if tokenIP != clientIP {
		return false
	}

	// 验证是否过期
	expireAt, err := strconv.ParseInt(expireStr, 10, 64)
	if err != nil {
		return false
	}
	if time.Now().Unix() >= expireAt {
		return false
	}

	// 验证签名
	payload := fmt.Sprintf("%s|%s", tokenIP, expireStr)
	h := hmac.New(sha256.New, sessionTokenSecret)
	h.Write([]byte(payload))
	expectedSig := hex.EncodeToString(h.Sum(nil))

	return hmac.Equal([]byte(signature), []byte(expectedSig))
}

// verifyCaptcha 根据验证码类型从请求头提取参数并验证
func (m *CaptchaMiddleware) verifyCaptcha(c *gin.Context) error {
	captchaType := m.service.GetType()
	params := map[string]string{"userIP": c.ClientIP()}

	switch captchaType {
	case "cloudflare":
		params["token"] = c.GetHeader("X-Cf-Turnstile-Token")
		if params["token"] == "" {
			return errors.New("请完成 Cloudflare Turnstile 验证")
		}

	case "tencent":
		params["ticket"] = c.GetHeader("X-Captcha-Ticket")
		params["randstr"] = c.GetHeader("X-Captcha-Randstr")
		if params["ticket"] == "" || params["randstr"] == "" {
			return errors.New("请完成腾讯云验证码验证")
		}

	case "geetest":
		params["lotNumber"] = c.GetHeader("X-Geetest-Lot-Number")
		params["captchaOutput"] = c.GetHeader("X-Geetest-Captcha-Output")
		params["passToken"] = c.GetHeader("X-Geetest-Pass-Token")
		params["genTime"] = c.GetHeader("X-Geetest-Gen-Time")
		if params["lotNumber"] == "" || params["captchaOutput"] == "" || params["passToken"] == "" || params["genTime"] == "" {
			return errors.New("请完成极验验证码验证")
		}

	case "google_v2", "google_v3":
		params["token"] = c.GetHeader("X-Recaptcha-Token")
		if params["token"] == "" {
			return errors.New("请完成 Google reCAPTCHA 验证")
		}
	}

	ok, err := m.service.Verify(c.Request.Context(), params)
	if err != nil {
		return err
	}
	if !ok {
		return errors.New("验证码验证失败，请重新验证")
	}
	return nil
}
