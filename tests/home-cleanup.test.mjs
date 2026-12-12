import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('正式首页固定 B，移除探索栏及切换/重播处理器', () => {
  const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
  assert.ok(app.includes("const homeLook = 'b'"));
  for (const removed of ['exploration-bar', 'home-look', 'home-replay', 'home-static']) {
    assert.ok(!app.includes(removed), removed);
  }
  assert.ok(app.includes('id="intent-form"'));
  assert.ok(app.includes('查看未交作业'));
  assert.ok(app.includes('homeMotion.start(homeLook, homeStatic)'));
});

test('品牌导航和 favicon 共用可缩放的像素树苗', () => {
  const mark = readFileSync(new URL('../dist/mark.svg', import.meta.url), 'utf8');
  const index = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.ok(mark.includes('viewBox="0 0 32 32"'));
  assert.ok(mark.includes('shape-rendering="crispEdges"'));
  assert.ok(mark.includes('#E7F3EC'));
  assert.equal((index.match(/mark.svg/g) || []).length, 2);
  assert.ok(index.includes('aria-label="一素校园首页" data-copy-aria-label-id="app.brand.home"'));
});
