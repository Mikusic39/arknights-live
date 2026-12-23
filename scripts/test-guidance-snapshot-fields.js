const assert = require('node:assert/strict');
const { parseBondTable } = require('../dist/engine/bonds');

// 盟约表尾 `[00 00 maxDeploy][u16 extraCount]` 解析
{
  const identifiers = new Set([7]);
  const head = Buffer.from([0, 1]);
  const row = Buffer.from([1, 0, 5, 0, 0, 7, 3]); // active=1, stack=5, identifier=7, charCount=3
  const tail = Buffer.from([0, 0, 9, 0, 0]); // maxDeploy=9, extraCount=0
  const table = parseBondTable(Buffer.concat([head, row, tail]), 0, identifiers);
  assert.ok(table);
  assert.equal(table.maxDeploy, 9);
  assert.deepEqual(table.rows, [{ identifier: 7, stackCount: 5, charCount: 3, active: true }]);

  // 379 等没有尾段的表不能误读
  const noTail = parseBondTable(Buffer.concat([head, row]), 0, identifiers);
  assert.ok(noTail);
  assert.equal(noTail.maxDeploy, null);
}

console.log('PASS snapshot fields: bond maxDeploy parsing');
