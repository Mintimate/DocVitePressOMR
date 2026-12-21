// One HTTP service serves the VitePress build and the same-origin docs API.
package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"

	"cloud-functions/internal/captcha"
	"cloud-functions/internal/config"
	"cloud-functions/internal/handler"
	"cloud-functions/internal/middleware"
)

var version = "dev"

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "9000"
	}
	if len(os.Args) == 2 && os.Args[1] == "healthcheck" {
		client := http.Client{Timeout: 3 * time.Second}
		resp, err := client.Get("http://127.0.0.1:" + port + "/api/v1/health")
		if err != nil || resp.StatusCode != http.StatusOK {
			os.Exit(1)
		}
		resp.Body.Close()
		return
	}
	gin.SetMode(gin.ReleaseMode)
	router := newRouter(config.Load(), os.Getenv("STATIC_DIR"))
	server := &http.Server{
		Addr: ":" + port, Handler: router,
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, IdleTimeout: 65 * time.Second,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	log.Printf("docs %s listening on %s", version, server.Addr)
	go func() {
		if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatal(err)
		}
	}()
	<-ctx.Done()
	drain, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := server.Shutdown(drain); err != nil {
		log.Print(err)
	}
}

func newRouter(cfg config.Config, staticDir string) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	var proxies []string
	if raw := strings.TrimSpace(os.Getenv("TRUSTED_PROXIES")); raw != "" {
		for _, p := range strings.Split(raw, ",") {
			proxies = append(proxies, strings.TrimSpace(p))
		}
	}
	if err := r.SetTrustedProxies(proxies); err != nil {
		panic(err)
	}
	captchaMW := middleware.NewCaptchaMiddleware(captcha.NewService(cfg))
	api := r.Group("/api/v1")
	api.Use(func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)
		c.Next()
	})
	api.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "version": version, "message": "Agent 代理服务运行正常"})
	})
	api.POST("/chat", captchaMW.VerifyCaptcha(), handler.AgentChat(cfg))
	api.POST("/chat/stream", captchaMW.VerifyCaptcha(), handler.AgentStreamChat(cfg))
	api.POST("/agent/chat/stream", captchaMW.VerifyCaptcha(), handler.AgentStreamChat(cfg))

	// /mcp is a retirement notice. Do not expose the old model/tool endpoints by default.
	if os.Getenv("ENABLE_LEGACY_MCP") == "true" {
		mcp := api.Group("/mcp")
		mcp.GET("/tools", handler.ToolsList(cfg))
		mcp.POST("/tools/call", handler.ToolsCall(cfg))
		mcp.POST("/llm/chat", captchaMW.VerifyCaptcha(), handler.LLMChat(cfg, config.NewAIClient(cfg)))
	}
	if staticDir != "" {
		site, err := handler.NewSite(staticDir)
		if err != nil {
			panic(err)
		}
		r.NoRoute(gin.WrapH(site))
	}
	return r
}
