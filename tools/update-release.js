'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');
const source = 'refs/heads/main';
const release = 'refs/heads/release';
const author = 'PICO Flash Studio';
const email = 'release@pico-flash-studio.invalid';
const title = 'PICO Flash Studio release';
const publicRoot = new Set([
  '.gitignore', 'LICENSE', 'README.md', 'THIRD_PARTY_NOTICES.md',
  'Start.bat', '启动.bat', 'main.js', 'package.json',
  'preload.js', 'project-package.js', 'repository.js', 'workspace.js', 'assets/app.ico',
]);
const localDirectory = /(?:^|\/)(?:\.git|\.local|__pycache__|Projects|Runtime|Temp|node_modules|logs|out|dist)(?:\/|$)/i;
const localFile = /(?:^|\/)(?:\.env(?:\.[^/]*)?|workspace\.json|UPLOAD\.md)$|\.(?:picoproj|uf2|zip|7z|exe|dll|pyc|tmp|log)$/i;

function git(args, options = {}) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} 失败。`);
  return result.stdout;
}

function releaseHead() {
  const result = spawnSync('git', ['rev-parse', '--verify', '--quiet', release], { cwd: root, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status === 0) return result.stdout.trim();
  if (result.status === 1) return null;
  throw new Error(result.stderr.trim() || '无法读取 release 分支。');
}

function checkTree(tree) {
  const entries = git(['ls-tree', '-r', '-z', tree]).split('\0').filter(Boolean);
  for (const record of entries) {
    const tab = record.indexOf('\t');
    const header = record.slice(0, tab);
    const filename = record.slice(tab + 1);
    const allowed = publicRoot.has(filename) || filename.startsWith('renderer/') || filename.startsWith('tools/');
    if (!header.startsWith('100644 blob ') && !header.startsWith('100755 blob ')) throw new Error(`发布分支不允许链接或子模块：${filename}`);
    if (!allowed || localDirectory.test(filename) || localFile.test(filename)) throw new Error(`发布清单里有未允许的文件：${filename}`);
  }
}

function updateRelease() {
  const worktrees = git(['worktree', 'list', '--porcelain']).split(/\r?\n/);
  if (worktrees.includes(`branch ${release}`)) throw new Error('请先切回本地开发分支，再更新 release。');

  const tree = git(['rev-parse', `${source}^{tree}`]).trim();
  checkTree(tree);
  const previous = releaseHead();
  if (previous) {
    const history = git(['log', '--format=%an%x09%ae%x09%cn%x09%ce%x09%B%x00', previous]);
    const identity = `${author}\t${email}\t${author}\t${email}\t${title}`;
    if (history.split('\0').some((record) => record.trim() && record.trim() !== identity)) {
      throw new Error('release 含有非发布提交，已停止更新。');
    }
    if (git(['rev-parse', `${previous}^{tree}`]).trim() === tree) {
      console.log('release 已是当前公开版本。');
      return;
    }
  }

  const date = new Date().toISOString();
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_NAME: author, GIT_COMMITTER_EMAIL: email, GIT_COMMITTER_DATE: date,
  };
  const parents = previous ? ['-p', previous] : [];
  const commit = git(['commit-tree', '--no-gpg-sign', tree, ...parents, '-m', title], { env }).trim();
  git(['update-ref', release, commit, previous || '0'.repeat(tree.length)]);
  console.log(`release 已更新：${commit.slice(0, 12)}`);
}

try {
  updateRelease();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
