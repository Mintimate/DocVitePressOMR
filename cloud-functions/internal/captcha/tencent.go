package captcha

import (
	"context"
	"net"
	"strconv"
	"strings"

	tencentcaptcha "github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/captcha/v20190722"
	"github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/common"
	"github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/common/profile"

	"cloud-functions/internal/config"
)

type tencentVerifier struct {
	client       *tencentcaptcha.Client
	appID        uint64
	appSecretKey string
}

func newTencentVerifier(cfg config.Config) *tencentVerifier {
	appID, err := strconv.ParseUint(strings.TrimSpace(cfg.TencentCaptchaAppID), 10, 64)
	appSecretKey := strings.TrimSpace(cfg.TencentAppSecretKey)
	secretID := strings.TrimSpace(cfg.TencentSecretID)
	secretKey := strings.TrimSpace(cfg.TencentSecretKey)
	if err != nil || appID == 0 || appSecretKey == "" || secretID == "" || secretKey == "" {
		return nil
	}

	settings := profile.NewClientProfile()
	settings.HttpProfile.ReqTimeout = 5
	switch cfg.TencentCaptchaEndpoint {
	case "", "captcha.tencentcloudapi.com", "captcha.intl.tencentcloudapi.com":
		settings.HttpProfile.Endpoint = cfg.TencentCaptchaEndpoint
	default:
		return nil
	}
	client, err := tencentcaptcha.NewClient(common.NewCredential(secretID, secretKey), "", settings)
	if err != nil {
		return nil
	}
	return &tencentVerifier{client: client, appID: appID, appSecretKey: appSecretKey}
}

func (v *tencentVerifier) verify(ctx context.Context, params map[string]string) (bool, error) {
	if v == nil {
		return false, ErrUnavailable
	}
	ticket, randstr, userIP := params["ticket"], params["randstr"], params["userIP"]
	if strings.TrimSpace(ticket) == "" || strings.TrimSpace(randstr) == "" || net.ParseIP(userIP) == nil {
		return false, nil
	}

	request := tencentcaptcha.NewDescribeCaptchaResultRequest()
	request.CaptchaType = common.Uint64Ptr(9)
	request.Ticket = common.StringPtr(ticket)
	request.Randstr = common.StringPtr(randstr)
	request.UserIp = common.StringPtr(userIP)
	request.CaptchaAppId = &v.appID
	request.AppSecretKey = &v.appSecretKey

	response, err := v.client.DescribeCaptchaResultWithContext(ctx, request)
	if err != nil || response == nil || response.Response == nil || response.Response.CaptchaCode == nil {
		return false, ErrUnavailable
	}
	result := response.Response
	return *result.CaptchaCode == 1 && (result.EvilLevel == nil || *result.EvilLevel == 0), nil
}
