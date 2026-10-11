import test from 'node:test';
import assert from 'node:assert/strict';
import {avatarImage,avatarChoices,validateAvatarFile,cropRectangle} from '../dist/avatar.js';

test('avatar presentation accepts only preset/private paths and escapes names',()=>{
  assert.match(avatarImage({url:'/assets/avatars/student-parrot.png'},'<name>',48),/alt="&lt;name&gt;的头像"/);
  assert.doesNotMatch(avatarImage({url:'javascript:alert(1)'},'同学'),/<img/);
  assert.doesNotMatch(avatarImage({url:'https://tracking.invalid/image.png'},'同学'),/<img/);
  assert.match(avatarImage({url:'/api/profile/avatar/123-ab',type:'upload'}),/account-avatar-upload/);
  assert.match(avatarChoices([{id:'student-parrot',name:'蓝白鹦鹉',url:'/assets/avatars/student-parrot.png'}],'student-parrot'),/aria-pressed="true"/);
});
test('client image checks reject unsupported/empty/oversized inputs before decoding',()=>{
  assert.match(validateAvatarFile({type:'image/svg+xml',size:20}),/PNG/);
  assert.match(validateAvatarFile({type:'image/png',size:2097153}),/2 MiB/);
  assert.match(validateAvatarFile({type:'image/jpeg',size:0}),/为空/);
  assert.equal(validateAvatarFile({type:'image/webp',size:2097152}),'');
});
test('square crop uses real geometry for portrait/landscape and preserves image corners',()=>{
  assert.deepEqual(cropRectangle(400,200,1,.5,.5),{x:.25,y:0,size:1});
  assert.deepEqual(cropRectangle(200,400,1,.5,.5),{x:0,y:.25,size:1});
  assert.deepEqual(cropRectangle(400,200,2,1,1),{x:.75,y:.5,size:.5});
  assert.deepEqual(cropRectangle(400,200,1,-1,2),{x:0,y:0,size:1});
});
test('original preset URLs retain stable menu/profile/choice dimensions without image transformation',()=>{
  for(const size of [32,48,64,96]){
    const html=avatarImage({type:'preset',url:'/assets/avatars/student-villager-doctor.png'},'同学',size);
    assert.match(html,new RegExp(`width="${size}" height="${size}"`));
    assert.match(html,/src="\/assets\/avatars\/student-villager-doctor\.png\?v=original-v1"/);
    assert.doesNotMatch(html,/account-avatar-upload|crop|canvas|pixelated/);
  }
  assert.match(avatarChoices([{id:'class-campus',name:'校园',url:'/assets/avatars/class-campus.png'}],'class-campus','academic'),/width="64" height="64"/);
});
test('fixed preset cache version does not admit supplied queries or change private upload URLs',()=>{
  assert.doesNotMatch(avatarImage({url:'/assets/avatars/student-parrot.png?v=untrusted'}),/<img/);
  assert.doesNotMatch(avatarImage({url:'/assets/avatars/student-parrot.png?tracking=1'}),/<img/);
  const upload=avatarImage({type:'upload',url:'/api/profile/avatar/private-id'});
  assert.match(upload,/src="\/api\/profile\/avatar\/private-id"/);
  assert.doesNotMatch(upload,/original-v1/);
});
