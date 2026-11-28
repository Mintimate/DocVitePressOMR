package middleware

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"

	"cloud-functions/internal/captcha"
	"cloud-functions/internal/config"
)

func TestCaptchaMiddlewareFailures(t *testing.T) {
	for _, test := range []struct {
		name      string
		enabled   bool
		headers   bool
		status    int
		errorCode string
	}{
		{name: "missing ticket", enabled: true, status: http.StatusBadRequest, errorCode: "captcha_required"},
		{name: "missing signing credentials", enabled: true, headers: true, status: http.StatusServiceUnavailable, errorCode: "captcha_unavailable"},
		{name: "explicitly disabled", status: http.StatusNoContent},
	} {
		t.Run(test.name, func(t *testing.T) {
			service := captcha.NewService(config.Config{CaptchaEnabled: test.enabled, CaptchaType: "tencent"})
			router := gin.New()
			router.POST("/chat", NewCaptchaMiddleware(service).VerifyCaptcha(), func(c *gin.Context) {
				c.Status(http.StatusNoContent)
			})

			req := httptest.NewRequest(http.MethodPost, "/chat", nil)
			if test.headers {
				req.Header.Set("X-Captcha-Ticket", "test-ticket")
				req.Header.Set("X-Captcha-Randstr", "test-randstr")
			}
			recorder := httptest.NewRecorder()
			router.ServeHTTP(recorder, req)

			if recorder.Code != test.status {
				t.Fatalf("status %d, want %d", recorder.Code, test.status)
			}
			if recorder.Header().Get("X-Session-Token") != "" {
				t.Fatal("issued a session token without successful verification")
			}
			if test.errorCode != "" {
				var body struct {
					Code string `json:"code"`
				}
				if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil || body.Code != test.errorCode {
					t.Fatalf("error code %q, want %q (decode error %v)", body.Code, test.errorCode, err)
				}
			}
		})
	}
}
