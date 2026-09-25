Local SeaweedFS service for development

This folder holds the S3 config and data for the local SeaweedFS instance
(the `seaweedfs` compose service) used as S3-compatible media storage in
development.

- `s3.json` defines the backend's credentials (`devaccesskey` /
  `devsecretkey`, development only) and allows anonymous reads of objects in
  the `infoscreen` bucket, which is created on startup.
- `data/` is created on first start and is git-ignored. Delete it for a clean
  bucket.

Compose service:
- S3 API: http://localhost:9000
- Admin UI: http://localhost:9001 (login `admin` / `admin`, development only)

The Django backend uses S3 when `AWS_S3_KEY`, `AWS_S3_SECRET` and
`AWS_S3_BUCKET` are set in `dev-environment/backend/openstream.env`.
