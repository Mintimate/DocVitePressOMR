package handler

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"cloud-functions/internal/config"
)

type agentChatRequest struct {
	Message        string `json:"message"`
	Query          string `json:"Query"`
	Context        string `json:"context"`
	ConversationID string `json:"conversation_id"`
}

type agentSSEEvent struct {
	Type    string `json:"type"`
	Content string `json:"content"`
}

var agentConversationIDPattern = regexp.MustCompile(`^[0-9A-Za-z_.-]{6,36}$`)

const maxAgentSSEFrameSize = 1024 * 1024

var errAgentStreamInterrupted = errors.New("Agent 响应在完成前中断，请重试。")

func AgentChat(cfg config.Config) gin.HandlerFunc {
	return func(c *gin.Context) {
		req, ok := bindAgentChatRequest(c)
		if !ok {
			return
		}

		resp, conversationID, err := createAgentRequest(c, cfg, req)
		if err != nil {
			c.JSON(http.StatusBadGateway, chatResponse{Success: false, Message: err.Error()})
			return
		}
		defer resp.Body.Close()

		c.Header("X-Agent-Conversation-Id", conversationID)
		if writeAgentRejection(c, resp.StatusCode) {
			return
		}
		if err := validateAgentSSE(resp); err != nil {
			c.JSON(http.StatusBadGateway, chatResponse{Success: false, Message: err.Error()})
			return
		}

		answer, err := collectAgentAnswer(resp.Body)
		if err != nil {
			c.JSON(http.StatusBadGateway, chatResponse{Success: false, Message: err.Error()})
			return
		}
		c.JSON(http.StatusOK, chatResponse{Success: true, Answer: answer})
	}
}

func AgentStreamChat(cfg config.Config) gin.HandlerFunc {
	return func(c *gin.Context) {
		req, ok := bindAgentChatRequest(c)
		if !ok {
			return
		}

		resp, conversationID, err := createAgentRequest(c, cfg, req)
		c.Header("X-Agent-Conversation-Id", conversationID)
		if resp != nil {
			defer resp.Body.Close()
			if writeAgentRejection(c, resp.StatusCode) {
				return
			}
		}

		c.Header("Content-Type", "text/event-stream")
		c.Header("Cache-Control", "no-cache")
		c.Header("Connection", "keep-alive")
		c.Header("X-Accel-Buffering", "no")
		if err != nil {
			if c.Request.Context().Err() == nil {
				writeAgentSSEError(c, "暂时无法连接 Agent 服务，请稍后重试。")
			}
			return
		}
		if err := validateAgentSSE(resp); err != nil {
			writeAgentSSEError(c, err.Error())
			return
		}

		err = readAgentSSEFrames(resp.Body, func(frame, data string) (bool, error) {
			if _, err := c.Writer.WriteString(frame); err != nil {
				return false, err
			}
			c.Writer.Flush()
			var event struct {
				Type string `json:"type"`
			}
			return data != "" && json.Unmarshal([]byte(data), &event) == nil && event.Type == "error_message", nil
		})
		if errors.Is(err, errAgentStreamInterrupted) && c.Request.Context().Err() == nil {
			writeAgentSSEError(c, errAgentStreamInterrupted.Error())
		}
	}
}

func bindAgentChatRequest(c *gin.Context) (agentChatRequest, bool) {
	var req agentChatRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, chatResponse{Success: false, Message: "请求参数错误: " + err.Error()})
		return req, false
	}
	if strings.TrimSpace(req.Message) == "" {
		req.Message = strings.TrimSpace(req.Query)
	}
	if strings.TrimSpace(req.Message) == "" {
		c.JSON(http.StatusBadRequest, chatResponse{Success: false, Message: "message is required"})
		return req, false
	}
	return req, true
}

// Forward only the Agent session, never the site's other cookies or authorization headers.
var agentSessionID = regexp.MustCompile("^[0-9a-f-]{36}$")

func createAgentRequest(c *gin.Context, cfg config.Config, req agentChatRequest) (*http.Response, string, error) {
	conversationID := normalizeAgentConversationID(req.ConversationID)
	payload, _ := json.Marshal(map[string]string{
		"message": strings.TrimSpace(req.Message),
		"context": req.Context,
	})

	upstreamReq, err := http.NewRequestWithContext(c.Request.Context(), http.MethodPost, cfg.AgentBaseURL+"/chat", bytes.NewReader(payload))
	if err != nil {
		return nil, conversationID, err
	}
	upstreamReq.Header.Set("Accept", "text/event-stream")
	upstreamReq.Header.Set("Content-Type", "application/json; charset=utf-8")
	upstreamReq.Header.Set("makers-conversation-id", conversationID)

	if cookie, err := c.Request.Cookie("omr_docs_sid"); err == nil && agentSessionID.MatchString(cookie.Value) {
		upstreamReq.AddCookie(&http.Cookie{Name: "omr_sid", Value: cookie.Value})
	}
	client := &http.Client{Timeout: 200 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Do(upstreamReq)
	if err != nil {
		return nil, conversationID, err
	}
	if resp.StatusCode == http.StatusOK {
		for _, cookie := range resp.Cookies() {
			if cookie.Name == "omr_sid" && agentSessionID.MatchString(cookie.Value) {
				http.SetCookie(c.Writer, &http.Cookie{Name: "omr_docs_sid", Value: cookie.Value, Path: "/api/v1/",
					Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: 7 * 86400})
				break
			}
		}
	}
	return resp, conversationID, nil
}

func writeAgentRejection(c *gin.Context, status int) bool {
	var message string
	switch status {
	case http.StatusRequestEntityTooLarge:
		message = "请求内容过长，请缩短问题后重试。"
	case http.StatusTooManyRequests:
		message = "AI 服务繁忙，请稍后重试。"
	default:
		return false
	}
	c.JSON(status, chatResponse{Success: false, Message: message})
	return true
}

func validateAgentSSE(resp *http.Response) error {
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("Agent 服务返回 HTTP %d，请稍后重试。", resp.StatusCode)
	}
	mediaType, _, err := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if err != nil || mediaType != "text/event-stream" {
		return errors.New("Agent 服务未返回有效的流式响应，请稍后重试。")
	}
	return nil
}

func collectAgentAnswer(reader io.Reader) (string, error) {
	var answer strings.Builder
	err := readAgentSSEFrames(reader, func(_, data string) (bool, error) {
		if data == "" || data == "[DONE]" {
			return false, nil
		}

		var event agentSSEEvent
		if err := json.Unmarshal([]byte(data), &event); err != nil {
			return false, errors.New("Agent 服务返回了无效的流式数据，请重试。")
		}
		switch event.Type {
		case "ai_response":
			answer.WriteString(event.Content)
		case "error_message":
			return false, errors.New(event.Content)
		}
		return false, nil
	})
	if err != nil {
		return "", err
	}
	text := answer.String()
	if strings.TrimSpace(text) == "" {
		return "", errors.New("Agent 服务没有生成回答，请稍后重试。")
	}
	return text, nil
}

// Forward only complete frames so an upstream read error cannot corrupt the
// error frame written by the proxy. A stream is complete only after [DONE].
func readAgentSSEFrames(reader io.Reader, consume func(frame, data string) (bool, error)) error {
	scanner := bufio.NewScanner(reader)
	scanner.Buffer(make([]byte, 0, 8192), maxAgentSSEFrameSize)
	scanner.Split(makeAgentSSELineSplitter())

	var frame, data strings.Builder
	firstLine := true
	for scanner.Scan() {
		line := scanner.Text()
		if firstLine {
			line = strings.TrimPrefix(line, "\uFEFF")
			firstLine = false
		}
		if line == "" {
			if frame.Len() == 0 {
				continue
			}
			frame.WriteByte('\n')
			payload := strings.TrimSuffix(data.String(), "\n")
			terminal, err := consume(frame.String(), payload)
			if err != nil {
				return err
			}
			if terminal || payload == "[DONE]" {
				return nil
			}
			frame.Reset()
			data.Reset()
			continue
		}

		if frame.Len()+len(line)+2 > maxAgentSSEFrameSize {
			return errAgentStreamInterrupted
		}
		frame.WriteString(line)
		frame.WriteByte('\n')
		if field, value, _ := strings.Cut(line, ":"); field == "data" {
			data.WriteString(strings.TrimPrefix(value, " "))
			data.WriteByte('\n')
		}
	}
	return errAgentStreamInterrupted
}

// Count a CR immediately as a line ending, then swallow an optional LF, even
// when it arrives in the next read. Never emit a line without its delimiter.
func makeAgentSSELineSplitter() bufio.SplitFunc {
	skipLF := false
	return func(data []byte, _ bool) (int, []byte, error) {
		start := 0
		if skipLF && len(data) > 0 {
			skipLF = false
			if data[0] == '\n' {
				start = 1
			}
		}
		end := bytes.IndexAny(data[start:], "\r\n")
		if end < 0 {
			return start, nil, nil
		}
		end += start
		skipLF = data[end] == '\r'
		return end + 1, data[start:end], nil
	}
}

func normalizeAgentConversationID(value string) string {
	value = strings.TrimSpace(value)
	if agentConversationIDPattern.MatchString(value) {
		return value
	}

	random := make([]byte, 8)
	if _, err := rand.Read(random); err == nil {
		return "agent-" + hex.EncodeToString(random)
	}
	return fmt.Sprintf("agent-%d", time.Now().UnixNano())
}

func writeAgentSSEError(c *gin.Context, content string) {
	data, _ := json.Marshal(agentSSEEvent{Type: "error_message", Content: content})
	_, _ = c.Writer.WriteString("data: " + string(data) + "\n\n")
	c.Writer.Flush()
}
