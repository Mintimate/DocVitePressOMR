package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"cloud-functions/internal/config"
)

func fixture(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	for _, file := range []string{"index.html", "en/index.html", "zh/guide/index.html", "zh/guide/test.html", "404.html", "mcp/index.html", "assets/app.abcdef12.js", "assets/chunks/Fcitx5.wasm", "assets/chunks/libFcitx5Core.so", "sitemap.xml", "robots.txt", ".env"} {
		target := filepath.Join(dir, file)
		if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(target, []byte(file), 0644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func TestSiteRoutes(t *testing.T) {
	t.Setenv("ENABLE_LEGACY_MCP", "false")
	r := newRouter(config.Config{}, fixture(t))
	for _, tc := range []struct {
		path, lang string
		status     int
		expected   string
	}{
		{"/", "zh-CN", 200, "index.html"}, {"/", "en-US,zh;q=0.2", 302, "/en/"}, {"/en/", "", 200, "en/index.html"},
		{"/zh/guide", "", 301, "/zh/guide/"}, {"/zh/guide/", "", 200, "zh/guide/index.html"},
		{"/zh/guide/test", "", 200, "zh/guide/test.html"}, {"/zh/guide/test.html", "", 200, "zh/guide/test.html"},
		{"/guide/test?x=1", "", 301, "/zh/guide/test?x=1"}, {"/demo/", "", 301, "/zh/demo/"}, {"/zh/guide/index.html", "", 301, "/zh/guide/"},
		{"/mcp", "", 200, "mcp/index.html"}, {"/mcp/anything", "", 200, "mcp/index.html"},
		{"/.env", "", 404, "404.html"}, {"/%2e%2e/etc/passwd", "", 404, "404.html"}, {"/assets/", "", 404, "404.html"},
		{"/api/v1/mcp/tools", "", 404, "not found"}, {"/api/v1/health", "", 200, "\"status\":\"ok\""},
		{"/bad-link", "", 404, "404.html"}, {"/sitemap.xml", "", 200, "sitemap.xml"}, {"/robots.txt", "", 200, "robots.txt"},
	} {
		w := httptest.NewRecorder()
		req := httptest.NewRequest("GET", tc.path, nil)
		req.Header.Set("Accept-Language", tc.lang)
		r.ServeHTTP(w, req)
		value := w.Body.String()
		if tc.status/100 == 3 {
			value = w.Header().Get("Location")
		}
		if w.Code != tc.status || !strings.Contains(value, tc.expected) {
			t.Errorf("%s: %d %q", tc.path, w.Code, value)
		}
	}
	for _, p := range []string{"/assets/chunks/Fcitx5.wasm", "/assets/chunks/libFcitx5Core.so", "/assets/app.abcdef12.js"} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("HEAD", p, nil))
		if w.Code != 200 || w.Body.Len() != 0 {
			t.Fatal(p, w.Code)
		}
		if strings.HasSuffix(p, "wasm") && w.Header().Get("Content-Type") != "application/wasm" {
			t.Error("invalid WebAssembly MIME")
		}
		if strings.Contains(w.Header().Get("Cache-Control"), "immutable") != strings.HasSuffix(p, ".js") {
			t.Error("wrong cache policy", p)
		}
	}
}

func TestSessionAndCaptcha(t *testing.T) {
	const uuid = "00000000-0000-4000-8000-000000000001"
	calls := 0
	agent := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.URL.Path != "/chat" || r.Header.Get("makers-conversation-id") != "abc123" || r.Header.Get("Authorization") != "" {
			t.Error("incorrect request")
		}
		want := ""
		if calls == 2 {
			want = "omr_sid=" + uuid
		}
		if r.Header.Get("Cookie") != want {
			t.Error("cookie isolation failed")
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Add("Set-Cookie", "unrelated=ignored")
		if calls == 1 {
			w.Header().Add("Set-Cookie", "omr_sid="+uuid+"; HttpOnly; Path=/")
		}
		io.WriteString(w, "data: {\"type\":\"ai_response\",\"content\":\"ok\"}\n\ndata: [DONE]\n\n")
	}))
	defer agent.Close()
	cfg := config.Config{AgentBaseURL: agent.URL}
	post := func(r http.Handler, sid string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/api/v1/agent/chat/stream", strings.NewReader("{\"message\":\"test\",\"conversation_id\":\"abc123\"}"))
		req.Header.Set("Cookie", "tracking=local; omr_docs_sid="+sid)
		req.Header.Set("Authorization", "Bearer ignore")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}
	r := newRouter(cfg, "")
	res := post(r, "invalid")
	cookies := res.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != "omr_docs_sid" || !cookies[0].HttpOnly || !cookies[0].Secure || cookies[0].Path != "/api/v1/" {
		t.Fatal("unexpected cookies")
	}
	if res = post(r, cookies[0].Value); res.Code != 200 || !strings.Contains(res.Body.String(), "[DONE]") {
		t.Fatal("stream failed")
	}
	cfg.CaptchaEnabled = true
	cfg.CaptchaType = "tencent"
	if res = post(newRouter(cfg, ""), ""); res.Code != 400 || !strings.Contains(res.Body.String(), "captcha_required") || calls != 2 {
		t.Fatal("captcha did not block upstream")
	}
}
