import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { localDir, storage, check, bucket as Bucket } from './config.js'

const { S3_TEST_ENDPOINT: endpoint } = process.env
if (endpoint && (process.env.NODE_ENV !== 'test' || new URL(endpoint).hostname !== '127.0.0.1'))
  throw Error('Test endpoint must use local loopback in test mode')
const s3 =
  storage === 's3'
    ? new S3Client({
        region: process.env.AWS_REGION || 'us-east-1',
        ...(endpoint
          ? { endpoint, forcePathStyle: true, requestChecksumCalculation: 'WHEN_REQUIRED' }
          : {}),
      })
    : null
const valid = (key) => check(/^rooms\/[a-f\d-]{36}\.webp$/.test(key), 404, 'Image not found.')
export async function putImage(input) {
  let Body
  try {
    const photo = sharp(input, { limitInputPixels: 24000000, failOn: 'error' })
    const info = await photo.metadata()
    if (!['png', 'jpeg', 'webp'].includes(info.format) || (info.pages || 1) > 1) throw Error()
    Body = await photo
      .rotate()
      .resize({ width: 1600, height: 1200, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer()
  } catch {
    check(false, 422, 'Choose a valid JPEG, PNG or WebP image under 24 megapixels.')
  }
  const Key = 'rooms/' + randomUUID() + '.webp'
  if (s3)
    await s3.send(
      new PutObjectCommand({
        Bucket,
        Key,
        Body,
        ContentType: 'image/webp',
        ServerSideEncryption: 'AES256',
      }),
    )
  else {
    await mkdir(join(localDir, 'rooms'), { recursive: true })
    await writeFile(join(localDir, Key), Body, { flag: 'wx' })
  }
  return Key
}
export async function getImage(Key) {
  valid(Key)
  try {
    if (!s3) return await readFile(join(localDir, Key))
    const object = await s3.send(new GetObjectCommand({ Bucket, Key }))
    return Buffer.from(await object.Body.transformToByteArray())
  } catch (e) {
    if (e.code === 'ENOENT' || e.name === 'NoSuchKey') check(false, 404, 'Photo unavailable.')
    throw e
  }
}
export async function discardImage(Key) {
  if (!Key) return
  valid(Key)
  try {
    if (s3) await s3.send(new DeleteObjectCommand({ Bucket, Key }))
    else await unlink(join(localDir, Key))
  } catch {
    console.warn(JSON.stringify({ event: 'image_cleanup_failed', key: Key }))
  }
}
