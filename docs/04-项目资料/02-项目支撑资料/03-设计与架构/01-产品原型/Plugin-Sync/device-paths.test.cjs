const assert = require('node:assert/strict');
const {test} = require('node:test');
const path = require('node:path');
const {resolveDevicePath, deviceChildPath, magpieProfilePath} = require('./device-paths.js');
const win = {platform:'windows',home:'E:\\人员\\梁 青'};
const mac = {platform:'mac',home:'/Users/梁 青'};

test('profile selection follows host, absolute XDG, then the current user', () => {
  for (const target of [win,mac]) {
    const native=target===win?path.win32:path.posix;
    const xdg=native.join(target.home,'Config Roots');
    const portable=native.join(xdg,'Portable');
    assert.equal(magpieProfilePath({...target,profileDirectory:portable,xdgConfigHome:xdg}),portable);
    assert.equal(magpieProfilePath({...target,xdgConfigHome:xdg}),native.join(xdg,'magpie'));
    assert.equal(magpieProfilePath({...target,xdgConfigHome:'relative'}),native.join(target.home,'.config','magpie'));
    assert.equal(magpieProfilePath({...target,profileDirectory:'broken'}),'');
    assert.equal(magpieProfilePath({...target,home:''}),'');
  }
  assert.equal(magpieProfilePath({...win,xdgConfigHome:'\\ambiguous'}),'');
});
test('aliases use the target user; canonical separators keep drives and shares intact', () => {
  for(const value of ['%userprofile%/资料//./模板/', '~\\资料\\模板', 'e:/人员/梁 青/资料/模板'])
    assert.equal(resolveDevicePath(value,win),'E:\\人员\\梁 青\\资料\\模板');
  assert.equal(resolveDevicePath('~/目录',mac),'/Users/梁 青/目录');
  assert.equal(resolveDevicePath('~/目录',{...mac,home:'/'}),'/目录');
  for(const value of ['//nas/共享/Magpie 1/', '\\\\nas\\共享\\Magpie 1'])
    assert.equal(resolveDevicePath(value,win),'\\\\nas\\共享\\Magpie 1');
  assert.equal(deviceChildPath('\\\\nas\\共享','vane/config.json','windows'),'\\\\nas\\共享\\vane\\config.json');
  assert.equal(deviceChildPath('D:\\','config.json','windows'),'D:\\config.json');
});
test('invalid or ambiguous paths produce no candidate', () => {
  for(const value of ['C:Notes','\\Notes','C:/bad/../config','\\\\nas','%UNKNOWN%/a','C:/aux.txt','C:/bad./file','C:/a:b','\\\\.\\C:','\\\\?\\C:\\file','/Users/first/.config','C:/a\u0000b'])
    assert.equal(resolveDevicePath(value,win),'',value);
  for(const value of ['C:/Users/alex','~/../other','relative','//nas/share'])assert.equal(resolveDevicePath(value,mac),'',value);
  for(const value of ['../else','/etc/passwd','C:child'])assert.equal(deviceChildPath(win.home,value,'windows'),'');
});
