# The migrations as an image: the schema changes ship with the release they
# belong to, and the same image runs in compose and as a Kubernetes Job.
# dbmate applies them; its static binary is taken from the official image.
FROM ghcr.io/amacneil/dbmate:2.38.2 AS dbmate

FROM alpine:3.24.4
COPY --from=dbmate /usr/local/bin/dbmate /usr/local/bin/dbmate
COPY --chmod=755 migrate.sh /usr/local/bin/migrate
COPY postgres /migrations/postgres
COPY timescale /migrations/timescale
# numeric, so Kubernetes can verify that it is not root
USER 70:70
ENTRYPOINT ["migrate"]
CMD []
