// File storage for the marketplace (spec 0008, résumés). R2 through the S3 API, created on first use from
// the same env the rest of the backend uses. Tests pass their own { bucket, put, get, remove } instead.
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'

export function r2Storage(env = process.env) {
  let client = null
  const s3 = () => {
    if (client) return client
    const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = env
    if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
      throw Object.assign(new Error('R2 is not configured'), { code: 'NO_STORAGE' })
    }
    client = new S3Client({
      region: 'auto',
      endpoint: env.R2_ENDPOINT || `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
    })
    return client
  }
  const bucket = env.R2_BUCKET_NAME || 'yzi-application-files'
  return {
    bucket,
    async put(key, body, contentType) {
      await s3().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }))
    },
    async get(key) {
      const out = await s3().send(new GetObjectCommand({ Bucket: bucket, Key: key }))
      return Buffer.from(await out.Body.transformToByteArray())
    },
    async remove(key) {
      await s3().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
    },
  }
}
