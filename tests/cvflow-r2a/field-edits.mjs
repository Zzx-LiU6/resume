import assert from 'node:assert/strict';
import test from 'node:test';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';
import { applyEdits, collectTargets, prepareEdits } from '../../lib/ai-edits.ts';
import { parseResponse } from '../../lib/ai-contract.ts';

const sample = fixtures.fixture('en');
const targets = collectTargets(sample, ['intro','evaluation','work','internship','project','skills'].map(type=>({type,visible:true})));
const original = targets.find((target) => target.section === 'work');
const change = {...original,value:['First revised task','Second revised task']};
const request = {version:2,requestId:'unit-1',lang:'en',jd:'',mode:'general',targets};

test('response validation binds request identity and rejects malformed or unrelated fields', () => {
  const valid = {version:2,requestId:request.requestId,changes:[change]};
  assert.deepEqual(parseResponse(valid,request),[change]);
  const invalid = [
    null, 'Synthetic plain text', {},
    {...valid,requestId:'old-request'}, {...valid,version:1},
    {...valid,changes:[change,change]},
    {...valid,changes:[{...change,value:'not an array'}]},
    {...valid,changes:[{...change,value:['Wrong length']}]},
    {...valid,changes:[{...change,id:'missing-id'}]},
    {...valid,changes:[{...change,field:'org'}]},
    {...valid,changes:[{...change,path:'work.0.org'}]},
    {...valid,changes:[{...change,section:'campus'}]},
  ];
  for (const payload of invalid) assert.equal(parseResponse(payload,request),null);
  assert.deepEqual(parseResponse({...valid,changes:[original]},request),[]);
});

test('apply and undo track stable IDs across reordering and preserve independent edits and facts', () => {
  const edits = prepareEdits(targets,[change]);
  const other = {...sample.work[0],id:'w2',org:'Other company',bullets:['Other tasks']};
  const moved = {...sample,work:[other,{...sample.work[0],role:'Manual role correction'}]};
  const applied = applyEdits(moved,edits);
  assert.equal(applied.applied.length,1);
  assert.strictEqual(applied.data.work[0],other);
  assert.deepEqual(applied.data.work[1],{...sample.work[0],role:'Manual role correction',bullets:change.value});
  const changedLater = {...applied.data,work:applied.data.work.toReversed(), evaluation:'Independent edit'};
  const undone = applyEdits(changedLater,applied.applied,true);
  assert.deepEqual(undone.data.work[0].bullets,original.value);
  assert.equal(undone.data.work[0].role,'Manual role correction');
  assert.equal(undone.data.evaluation,'Independent edit');
});

test('delete or replace a target in the same position never recreates or modifies another row', () => {
  const edits = prepareEdits(targets,[change]);
  const deleted = {...sample,work:[]};
  const other = {...sample,work:[{...sample.work[0],id:'w-alternative'}]};
  for (const data of [deleted,other]) {
    const forward = applyEdits(data,edits);
    const reverse = applyEdits(data,edits,true);
    assert.deepEqual(forward,{data,applied:[],skipped:1});
    assert.deepEqual(reverse,{data,applied:[],skipped:1});
    assert.strictEqual(forward.data,data);
    assert.strictEqual(reverse.data,data);
  }
});
