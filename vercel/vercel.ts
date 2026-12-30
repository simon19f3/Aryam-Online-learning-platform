// Deploy this directory as a separate Vercel project. The applications run on Coolify.
const origin = process.env.ARYAM_ORIGIN;
if (!origin || !/^https:\/\/srv[0-9]+\.hstgr\.cloud$/.test(origin)) {
  throw new Error('Set ARYAM_ORIGIN to the HTTPS origin of your Hostinger VPS, without a trailing slash.');
}

export const config = {
  framework: null,
  installCommand: '',
  buildCommand: "node -e \"require('node:fs').mkdirSync('public', {recursive:true})\"",
  outputDirectory: 'public',
  rewrites: [{ source: '/:path*', destination: origin + '/:path*' }],
  headers: [{
    source: '/api/:path*',
    headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
  }],
};
