// Package config holds all runtime configuration loaded from environment variables.
//
// 环境变量说明：
//
//	KNOWLEDGE_API_URL     — CNB 知识库查询 API 端点
//	CNB_TOKEN             — 知识库认证 token
//	KNOWLEDGE_TOP_K       — （可选）知识库返回条数，默认 5
//	AI_BASE_URL           — OpenAI 兼容 API 基础 URL
//	AI_API_KEY            — AI API 密钥
//	AI_MODEL              — 模型名称，如 hunyuan-t1-20250711
//	AI_MCP_BASE_URL       — （可选）MCP 专用 AI 基础 URL，留空则复用 AI_BASE_URL
//	RAG_SYSTEM_PROMPT     — （可选）RAG 系统提示词
//	AGENT_BASE_URL        — （可选）Oh My Rime Agent 服务地址，默认 https://oh-my-rime.agent.mintimate.cc
//	CAPTCHA_ENABLED       — true 或 1 启用验证码，留空则根据 CAPTCHA_TYPE 是否非空判断
//	CAPTCHA_TYPE          — 验证码类型: cloudflare / tencent / geetest / google_v2 / google_v3
//	CAPTCHA_APP_ID        — 腾讯云验证码应用 ID
//	CAPTCHA_APP_SECRET_KEY — 腾讯云验证码应用密钥，仅服务端使用
//	CAPTCHA_TENCENT_SECRET_ID  — 有验证码票据核验权限的腾讯云 API SecretId
//	CAPTCHA_TENCENT_SECRET_KEY — 对应的腾讯云 API SecretKey
//	CAPTCHA_TENCENT_ENDPOINT   — 腾讯云验证码 API 域名，国际站使用 captcha.intl.tencentcloudapi.com
//	CLOUDFLARE_SECRET_KEY — Cloudflare Turnstile 服务端密钥
//	CLOUDFLARE_URL        — Cloudflare Turnstile 验证接口 URL
package config

import (
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	openai "github.com/sashabaranov/go-openai"
)

// Config holds all runtime configuration loaded from environment variables.
type Config struct {
	// 知识库
	KnowledgeAPIURL string
	KnowledgeToken  string
	KnowledgeTopK   int
	// AI
	AIBaseURL    string
	AIAPIKey     string
	AIModel      string
	AIMCPBaseURL string // MCP 专用 AI 基础 URL，留空则复用 AIBaseURL
	// RAG
	RAGSystemPrompt string
	// Agent
	AgentBaseURL string
	// 验证码
	CaptchaEnabled           bool // 显式控制验证码开关
	CaptchaType              string
	CloudflareSecretKey      string
	CloudflareURL            string
	TencentSecretID          string
	TencentSecretKey         string
	TencentCaptchaAppID      string
	TencentAppSecretKey      string
	TencentCaptchaEndpoint   string
	GeetestID                string
	GeetestKey               string
	GeetestURL               string
	GoogleRecaptchaSecretKey string
	GoogleRecaptchaURL       string
	GoogleMinScore           string
}

// Load reads configuration from environment variables.
func Load() Config {
	prompt := os.Getenv("RAG_SYSTEM_PROMPT")
	if prompt == "" {
		prompt = "你是 Oh My Rime（薄荷输入法）的知识库助手，请根据提供的知识库内容回答用户关于 Rime 输入法配置、使用和问题排查的问题。如果知识库中没有相关内容，请如实告知用户。"
	}

	cfURL := os.Getenv("CLOUDFLARE_URL")
	if cfURL == "" {
		cfURL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
	}

	gtURL := os.Getenv("GEETEST_URL")
	if gtURL == "" {
		gtURL = "http://gcaptcha4.geetest.com/validate"
	}

	grURL := os.Getenv("GOOGLE_RECAPTCHA_URL")
	if grURL == "" {
		grURL = "https://www.recaptcha.net/recaptcha/api/siteverify"
	}

	// 知识库 top_k
	topK := 5
	if v := os.Getenv("KNOWLEDGE_TOP_K"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			topK = n
		}
	}

	// 验证码开关：优先读 CAPTCHA_ENABLED，否则根据 CAPTCHA_TYPE 是否非空判断
	captchaType := strings.TrimSpace(os.Getenv("CAPTCHA_TYPE"))
	captchaEnabled := captchaType != ""
	if v := strings.TrimSpace(os.Getenv("CAPTCHA_ENABLED")); v != "" {
		captchaEnabled = strings.EqualFold(v, "true") || v == "1"
	}
	captchaAppID := envWithFallback("CAPTCHA_APP_ID", "AI_CAPTCHA_APP_ID")
	tencentSecretID := strings.TrimSpace(os.Getenv("CAPTCHA_TENCENT_SECRET_ID"))
	tencentSecretKey := strings.TrimSpace(os.Getenv("CAPTCHA_TENCENT_SECRET_KEY"))
	if tencentSecretID == "" && tencentSecretKey == "" {
		tencentSecretID = strings.TrimSpace(os.Getenv("TENCENTCLOUD_SECRET_ID"))
		tencentSecretKey = strings.TrimSpace(os.Getenv("TENCENTCLOUD_SECRET_KEY"))
	}

	// MCP 专用 AI 基础 URL
	aiMCPBaseURL := os.Getenv("AI_MCP_BASE_URL")
	if aiMCPBaseURL == "" {
		aiMCPBaseURL = os.Getenv("AI_BASE_URL")
	}

	return Config{
		KnowledgeAPIURL:          os.Getenv("KNOWLEDGE_API_URL"),
		KnowledgeToken:           os.Getenv("CNB_TOKEN"),
		KnowledgeTopK:            topK,
		AIBaseURL:                os.Getenv("AI_BASE_URL"),
		AIAPIKey:                 os.Getenv("AI_API_KEY"),
		AIModel:                  os.Getenv("AI_MODEL"),
		AIMCPBaseURL:             aiMCPBaseURL,
		RAGSystemPrompt:          prompt,
		AgentBaseURL:             agentBaseURL(),
		CaptchaEnabled:           captchaEnabled,
		CaptchaType:              captchaType,
		CloudflareSecretKey:      os.Getenv("CLOUDFLARE_SECRET_KEY"),
		CloudflareURL:            cfURL,
		TencentSecretID:          tencentSecretID,
		TencentSecretKey:         tencentSecretKey,
		TencentCaptchaAppID:      captchaAppID,
		TencentAppSecretKey:      os.Getenv("CAPTCHA_APP_SECRET_KEY"),
		TencentCaptchaEndpoint:   envWithFallback("CAPTCHA_TENCENT_ENDPOINT", "TENCENTCLOUD_CAPTCHA_ENDPOINT"),
		GeetestID:                os.Getenv("GEETEST_ID"),
		GeetestKey:               os.Getenv("GEETEST_KEY"),
		GeetestURL:               gtURL,
		GoogleRecaptchaSecretKey: os.Getenv("GOOGLE_RECAPTCHA_SECRET_KEY"),
		GoogleRecaptchaURL:       grURL,
		GoogleMinScore:           os.Getenv("GOOGLE_MIN_SCORE"),
	}
}

func envWithFallback(name, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(name)); value != "" {
		return value
	}
	return strings.TrimSpace(os.Getenv(fallback))
}

func agentBaseURL() string {
	if value := strings.TrimSpace(os.Getenv("AGENT_BASE_URL")); value != "" {
		return strings.TrimRight(value, "/")
	}
	return "https://oh-my-rime.agent.mintimate.cc"
}

// CORSMiddleware returns a Gin middleware that sets CORS headers and handles OPTIONS preflight.
func CORSMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Access-Control-Allow-Origin", "*")
		c.Header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Content-Type, Accept, Authorization, Mcp-Session-Id, X-Captcha-Ticket, X-Captcha-Randstr, X-Geetest-Lot-Number, X-Geetest-Captcha-Output, X-Geetest-Pass-Token, X-Geetest-Gen-Time, X-Recaptcha-Token, X-Recaptcha-Action, X-Cf-Turnstile-Token, X-Session-Token, X-Agent-Conversation-Id")
		c.Header("Access-Control-Expose-Headers", "Mcp-Session-Id, X-Session-Token, X-Agent-Conversation-Id")
		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

// NewAIClient creates an OpenAI-compatible client from Config.
func NewAIClient(cfg Config) *openai.Client {
	c := openai.DefaultConfig(cfg.AIAPIKey)
	if cfg.AIBaseURL != "" {
		c.BaseURL = cfg.AIBaseURL
	}
	c.HTTPClient = &http.Client{
		Timeout: 0,
		Transport: &http.Transport{
			MaxIdleConns:       100,
			IdleConnTimeout:    90 * time.Second,
			DisableCompression: true,
		},
	}
	return openai.NewClientWithConfig(c)
}
