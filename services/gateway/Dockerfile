FROM golang:1.23-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN go build -o gateway .

FROM alpine:3.19
WORKDIR /app
COPY --from=builder /app/gateway .
# an unprivileged user ("nobody"), numeric so Kubernetes can verify it
USER 65534:65534
EXPOSE 8080
CMD ["./gateway"]
