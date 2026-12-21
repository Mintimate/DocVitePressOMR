# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY .vitepress ./.vitepress
COPY public ./public
COPY zh ./zh
COPY en ./en
COPY index.md vite.config.mjs ./
COPY .cnb/scripts/check-site.mjs ./check-site.mjs
ARG SITE_CONFIG_REV=local
RUN --mount=type=secret,id=site_env,target=/src/.env.production.local \
    test -n "$SITE_CONFIG_REV" && npm test && npm run build && node check-site.mjs

FROM golang:1.25-bookworm AS backend
WORKDIR /src
ENV CGO_ENABLED=0
COPY cloud-functions/go.mod cloud-functions/go.sum ./
RUN go mod download
COPY cloud-functions/ ./
ARG VERSION=dev
RUN go test ./... && go build -trimpath -ldflags="-s -w -X main.version=$VERSION" -o /docs .

FROM scratch
ARG VERSION=dev
ARG REVISION=dev
LABEL org.opencontainers.image.version=$VERSION org.opencontainers.image.revision=$REVISION
COPY --from=backend /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=backend /docs /docs
COPY --from=web /src/.vitepress/dist/ /site/
ENV PORT=8080 STATIC_DIR=/site AGENT_BASE_URL=http://oh-my-rime-agent:9001 \
    CAPTCHA_ENABLED=true CAPTCHA_TYPE=tencent
USER 10001:10001
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=8s --retries=3 CMD ["/docs","healthcheck"]
ENTRYPOINT ["/docs"]
