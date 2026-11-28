package handler

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"testing/iotest"

	"cloud-functions/internal/config"

	"github.com/gin-gonic/gin"
)

func TestAgentProxyStreamCompletion(t *testing.T) {
	const answerFrame = "data: {\"type\":\"ai_response\",\"content\":\"部分回答\"}\n\n"
	const blankAnswerFrame = "data: {\"type\":\"ai_response\",\"content\":\" \\n\\t\"}\n\n"
	const doneFrame = "data: [DONE]\n\n"
	const errorFrame = "data: {\"type\":\"error_message\",\"content\":\"上游错误\"}\n\n"
	const eventStream = "text/event-stream; charset=utf-8"

	cases := []struct {
		name         string
		contentType  string
		upstreamBody string
		abortWrite   bool
		wantStream   string
		complete     bool
		proxyError   bool
	}{
		{"complete", eventStream, answerFrame + doneFrame, false, answerFrame + doneFrame, true, false},
		{"no answer", eventStream, doneFrame, false, doneFrame, false, false},
		{"blank answer", eventStream, blankAnswerFrame + doneFrame, false, blankAnswerFrame + doneFrame, false, false},
		{"upstream terminal error", eventStream, answerFrame + errorFrame, false, answerFrame + errorFrame, false, false},
		{"eof before done", eventStream, answerFrame, false, answerFrame, false, true},
		{"unfinished done", eventStream, answerFrame + "data: [DONE]\n", false, answerFrame, false, true},
		{"read error in frame", eventStream, answerFrame + "data: {\"partial\"", true, answerFrame, false, true},
		{"html response", "text/html; charset=utf-8", "<html>upstream page</html>", false, "", false, true},
	}

	gin.SetMode(gin.TestMode)
	previousTransport := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = previousTransport })
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			http.DefaultTransport = agentRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				if r.URL.Path != "/chat" || r.Header.Get("makers-conversation-id") != "test-conversation" {
					t.Errorf("unexpected upstream request: %s", r.URL.Path)
				}
				var body io.Reader = strings.NewReader(tc.upstreamBody)
				if tc.abortWrite {
					body = io.MultiReader(body, iotest.ErrReader(io.ErrUnexpectedEOF))
				}
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": {tc.contentType}},
					Body:       io.NopCloser(body),
				}, nil
			})
			cfg := config.Config{AgentBaseURL: "https://agent.example"}

			stream := performAgentChat(AgentStreamChat(cfg))
			if stream.Code != http.StatusOK || stream.Header().Get("Content-Type") != "text/event-stream" {
				t.Fatalf("unexpected streaming response: %d %v", stream.Code, stream.Header())
			}
			if !strings.HasPrefix(stream.Body.String(), tc.wantStream) {
				t.Fatalf("unexpected frames: %q", stream.Body.String())
			}
			remainder := strings.TrimPrefix(stream.Body.String(), tc.wantStream)
			if !tc.proxyError {
				if remainder != "" {
					t.Fatalf("unexpected output after a terminal frame: %q", remainder)
				}
			} else {
				var event agentSSEEvent
				data, isFrame := strings.CutPrefix(remainder, "data: ")
				data, isDelimited := strings.CutSuffix(data, "\n\n")
				if !isFrame || !isDelimited || json.Unmarshal([]byte(data), &event) != nil || event.Type != "error_message" || event.Content == "" {
					t.Fatalf("expected a standalone error frame, got %q", remainder)
				}
			}

			collected := performAgentChat(AgentChat(cfg))
			var response chatResponse
			if err := json.Unmarshal(collected.Body.Bytes(), &response); err != nil {
				t.Fatal(err)
			}
			if tc.complete {
				if collected.Code != http.StatusOK || !response.Success || response.Answer != "部分回答" {
					t.Fatalf("unexpected collected answer: %d %+v", collected.Code, response)
				}
			} else if collected.Code != http.StatusBadGateway || response.Success || response.Answer != "" {
				t.Fatalf("incomplete reply was accepted: %d %+v", collected.Code, response)
			}
		})
	}
}

func TestAgentProxyPreservesUpstreamRejection(t *testing.T) {
	const upstreamDiagnostic = "private upstream diagnostic"
	gin.SetMode(gin.TestMode)
	previousTransport := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = previousTransport })
	cfg := config.Config{AgentBaseURL: "https://agent.example"}
	for _, status := range []int{http.StatusRequestEntityTooLarge, http.StatusTooManyRequests} {
		t.Run(strconv.Itoa(status), func(t *testing.T) {
			http.DefaultTransport = agentRoundTripFunc(func(*http.Request) (*http.Response, error) {
				return &http.Response{
					StatusCode: status,
					Header:     http.Header{"Content-Type": {"application/json"}},
					Body:       io.NopCloser(strings.NewReader(`{"error":"` + upstreamDiagnostic + `"}`)),
				}, nil
			})
			for _, route := range []struct {
				name    string
				handler gin.HandlerFunc
			}{
				{"stream", AgentStreamChat(cfg)},
				{"json", AgentChat(cfg)},
			} {
				t.Run(route.name, func(t *testing.T) {
					result := performAgentChat(route.handler)
					if result.Code != status || !strings.HasPrefix(result.Header().Get("Content-Type"), "application/json") {
						t.Fatalf("expected HTTP %d JSON, got HTTP %d %v", status, result.Code, result.Header())
					}
					var response chatResponse
					if err := json.Unmarshal(result.Body.Bytes(), &response); err != nil || response.Success || response.Message == "" {
						t.Fatalf("expected a failure message, got %s", result.Body.String())
					}
					if strings.Contains(result.Body.String(), upstreamDiagnostic) {
						t.Fatal("proxy returned upstream diagnostics")
					}
				})
			}
		})
	}
}

func TestCollectAgentAnswerSSELineEndings(t *testing.T) {
	for _, newline := range []string{"\n", "\r\n", "\r"} {
		t.Run(strconv.Quote(newline), func(t *testing.T) {
			stream := strings.Join([]string{
				"\uFEFF: keep-alive", "",
				`data: {"type":"ai_response",`, `data:"content":"回答"}`, "",
				"data: [DONE]", "", "",
			}, newline)
			answer, err := collectAgentAnswer(iotest.OneByteReader(strings.NewReader(stream)))
			if err != nil || answer != "回答" {
				t.Fatalf("collecting split SSE frames: answer=%q, error=%v", answer, err)
			}
		})
	}
}

type agentRoundTripFunc func(*http.Request) (*http.Response, error)

func (fn agentRoundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return fn(r)
}

func performAgentChat(handler gin.HandlerFunc) *httptest.ResponseRecorder {
	const body = `{"message":"如何安装 Rime？","conversation_id":"test-conversation"}`
	response := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(response)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	ctx.Request.Header.Set("Content-Type", "application/json")
	handler(ctx)
	return response
}
