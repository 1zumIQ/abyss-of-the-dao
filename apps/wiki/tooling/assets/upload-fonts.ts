import { put } from '@vercel/blob';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');

// Read BLOB_READ_WRITE_TOKEN from .env.local manually
let token: string | undefined = process.env.BLOB_READ_WRITE_TOKEN;
if (!token) {
  const envLocalPath = path.join(projectRoot, '.env.local');
  if (fs.existsSync(envLocalPath)) {
    const envLocalContent = fs.readFileSync(envLocalPath, 'utf8');
    const match = envLocalContent.match(/BLOB_READ_WRITE_TOKEN="?([^"\s]+)"?/);
    if (match) {
      token = match[1];
    }
  }
}

if (!token) {
  console.error('Error: BLOB_READ_WRITE_TOKEN is missing in .env.local and process.env');
  process.exit(1);
}

const fontFiles = [
  'noto-sans-sc-chinese-simplified-400-normal.woff',
  'noto-sans-sc-chinese-simplified-700-normal.woff',
  'noto-sans-sc-chinese-simplified-900-normal.woff',
];

async function main() {
  console.log('Uploading Noto Sans SC fonts to Vercel Blob...');
  
  for (const filename of fontFiles) {
    let fileBuffer: Buffer;
    const localPath = path.join(
      projectRoot,
      'node_modules/@fontsource/noto-sans-sc/files',
      filename
    );
    
    if (fs.existsSync(localPath)) {
      console.log(`Reading ${filename} from local node_modules...`);
      fileBuffer = fs.readFileSync(localPath);
    } else {
      const url = `https://unpkg.com/@fontsource/noto-sans-sc@5.2.9/files/${filename}`;
      console.log(`Downloading ${filename} from ${url}...`);
      const response = await fetch(url);
      if (!response.ok) {
        console.error(`Failed to download ${filename} from ${url}: ${response.statusText}`);
        process.exit(1);
      }
      fileBuffer = Buffer.from(await response.arrayBuffer());
    }
    
    console.log(`Uploading ${filename} to Vercel Blob...`);
    const blob = await put(`fonts/${filename}`, fileBuffer, {
      access: 'public',
      token,
    });
    
    console.log(`Successfully uploaded ${filename}!`);
    console.log(`URL: ${blob.url}\n`);
  }
}

main().catch((err) => {
  console.error('Upload failed:', err);
  process.exit(1);
});
