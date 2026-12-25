// Run on a fresh EC2 checkout and after a package or UI change. Do not migrate
// the database or create users during an Auto Scaling event.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 12))
  throw Error('Install Node.js 24 and npm before starting Roomly.')

const npm = (args) => {
  // Keep database and account secrets out of dependency and build subprocesses.
  const {
    PATH,
    HOME,
    TMPDIR,
    LANG,
    SystemRoot,
    ComSpec,
    TEMP,
    USERPROFILE,
    npm_config_cache,
    npm_config_offline,
  } = process.env
  const cli = process.platform === 'win32' && process.env.npm_execpath
  execFileSync(cli ? process.execPath : 'npm', cli ? [cli, ...args] : args, {
    stdio: 'inherit',
    env: {
      PATH,
      HOME,
      TMPDIR,
      LANG,
      SystemRoot,
      ComSpec,
      TEMP,
      USERPROFILE,
      npm_config_cache,
      npm_config_offline,
      NODE_ENV: 'production',
    },
  })
}
function digest(files) {
  const hash = createHash('sha256').update(process.version + process.platform + process.arch)
  for (const file of files.sort()) hash.update(file).update(readFileSync(file))
  return hash.digest('hex')
}
function matches(path, expected) {
  return existsSync(path) && readFileSync(path, 'utf8') === expected
}
const dependencies = digest(['package.json', 'package-lock.json'])
const marker = 'node_modules/.roomly-deps'
if (!matches(marker, dependencies) || !existsSync('node_modules/vite/bin/vite.js')) {
  npm(['ci', '--include=dev', '--no-fund', '--no-audit'])
  writeFileSync(marker, dependencies)
}

const assets = ['src', 'public'].flatMap((folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.parentPath + '/' + entry.name),
)
const build = digest([...assets, 'index.html', 'vite.config.js', 'package.json', 'package-lock.json'])
if (!matches('node_modules/.roomly-build', build) || !existsSync('dist/index.html')) {
  npm(['run', 'build'])
  writeFileSync('node_modules/.roomly-build', build)
}
