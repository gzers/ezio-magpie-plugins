"""在独立的 macOS WKWebView 中验证 Magpie 0.1.5631 的桌面插件页引导。

运行 python3 check_wkwebview.py，或加 --bridge /本地路径/pagebridge.js 离线复跑。
依赖 macOS 的 WebKit、Xcode Command Line Tools 和 Python 标准库。
本实验用合成父页面、wails URL 处理器和临时回环服务，只加载官方页面桥接脚本。
"""
import argparse
from datetime import datetime
import hashlib
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
from urllib.request import urlopen

BRIDGE_REVISION = '35b630e1b0302f0ed655501a41a813ea6ef82288'
BRIDGE_URL = (
    f'https://raw.githubusercontent.com/yetone/magpie/{BRIDGE_REVISION}/internal/gui/pagebridge.js'
)
BRIDGE_SHA256 = '5210e3848600cd5709c47975d90806ac7c9e9b764cd62817df6e971924917e8c'
PLUGIN_FOLDER = '/_magpie/plugin/0123456789abcdef0123456789abcdef/'

# The real bridge calls its parent with hello. A desktop page receives an empty service URL.
HOST_HTML = '''<!doctype html>
<iframe id="plugin" sandbox="allow-scripts" src="__PLUGIN_FOLDER__index.html"></iframe>
<script>
const frame = document.getElementById('plugin');
let handshakeComplete = false;
addEventListener('message', event => {
  if (event.source !== frame.contentWindow || event.origin !== 'null') return;
  const message = event.data;
  if (message?.magpie === 1 && message.method === 'hello') {
    const result = {context: {}, service: '', visible: true, dark: false};
    event.source.postMessage({magpie: 1, id: message.id, result}, '*');
    handshakeComplete = true;
  } else if (handshakeComplete && message === 'counts-ok') {
    window.webkit.messageHandlers.nativeResult.postMessage('ok');
  }
});
</script>'''

PLUGIN_HTML = '''<!doctype html>
<link rel="stylesheet" href="style.css">
<h1 id="check">test</h1>
<script src="pagebridge.js"></script>
<script src="boot.js"></script>'''

BOOT_SCRIPT = '''(async () => {
  await window.magpie.ready;
  const heading = document.getElementById('check');
  if (getComputedStyle(heading).color !== 'rgb(1, 2, 3)') return;
  if (magpie.service !== '') return;
  location.replace(magpie.service || '__SERVICE_URL__/ui');
})();'''

SERVICE_HTML = '''<!doctype html><script>
(async () => {
  const response = await fetch('/counts');
  const data = await response.json();
  if (response.ok && data.total === 7) parent.postMessage('counts-ok', '*');
})();
</script>'''

# The desktop policy names the sandboxed page's directory under the native scheme.
# Source: internal/gui/pluginpage.go, pagePolicy and ownSources at BRIDGE_REVISION.
NATIVE_SOURCE = r'''
#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>

static NSString *const PluginFolder = @"__PLUGIN_FOLDER__";
static NSString *const PluginPolicy =
    @"sandbox allow-scripts; default-src 'none'; "
     "script-src wails://localhost__PLUGIN_FOLDER__; "
     "style-src wails://localhost__PLUGIN_FOLDER__ 'unsafe-inline'; "
     "img-src wails://localhost__PLUGIN_FOLDER__ data:; "
     "font-src wails://localhost__PLUGIN_FOLDER__; media-src wails://localhost__PLUGIN_FOLDER__; "
     "connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; "
     "form-action 'none'; base-uri 'none'; frame-ancestors 'self'";

@interface Fixture : NSObject <WKURLSchemeHandler, WKScriptMessageHandler>
@property(copy) NSString *directory;
@property BOOL completed;
@end

@implementation Fixture
- (void)webView:(WKWebView *)view startURLSchemeTask:(id<WKURLSchemeTask>)task {
    NSURL *url = task.request.URL;
    NSDictionary *types = @{
        @"index.html": @"text/html", @"style.css": @"text/css",
        @"pagebridge.js": @"text/javascript", @"boot.js": @"text/javascript"
    };
    BOOL hostPage = [url.path isEqualToString:@"/"];
    NSString *file = hostPage ? @"host.html" : url.lastPathComponent;
    BOOL pluginFile = types[file] && [url.path isEqualToString:[PluginFolder stringByAppendingString:file]];
    NSData *data = nil;
    if ([url.host isEqualToString:@"localhost"] && (hostPage || pluginFile)) {
        data = [NSData dataWithContentsOfFile:[self.directory stringByAppendingPathComponent:file]];
    }
    NSMutableDictionary *headers = [NSMutableDictionary dictionary];
    headers[@"Content-Type"] = hostPage ? @"text/html" : (types[file] ?: @"text/plain");
    if (pluginFile) headers[@"Content-Security-Policy"] = PluginPolicy;
    NSHTTPURLResponse *response = [[NSHTTPURLResponse alloc] initWithURL:url
        statusCode:data ? 200 : 404 HTTPVersion:@"HTTP/1.1" headerFields:headers];
    [task didReceiveResponse:response];
    if (data) [task didReceiveData:data];
    [task didFinish];
}

- (void)webView:(WKWebView *)view stopURLSchemeTask:(id<WKURLSchemeTask>)task {}

- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message {
    if (message.frameInfo.isMainFrame && [message.body isEqual:@"ok"]) self.completed = YES;
}
@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        [NSApplication.sharedApplication setActivationPolicy:NSApplicationActivationPolicyProhibited];
        Fixture *fixture = [Fixture new];
        fixture.directory = @(argv[1]);
        WKWebViewConfiguration *config = [WKWebViewConfiguration new];
        config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
        [config setURLSchemeHandler:fixture forURLScheme:@"wails"];
        [config.userContentController addScriptMessageHandler:fixture name:@"nativeResult"];
        WKWebView *view = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 400, 260) configuration:config];
        NSURL *url = [NSURL URLWithString:@"wails://localhost/"];
        [view loadRequest:[NSURLRequest requestWithURL:url]];
        NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:15];
        while (!fixture.completed && deadline.timeIntervalSinceNow > 0) {
            [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.03]];
        }
        [view stopLoading];
        return fixture.completed ? 0 : 2;
    }
}
'''


class Service(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/ui':
            body = SERVICE_HTML.encode()
            self.server.ui_hits += 1
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            # The iframe's origin is opaque. The service's own CSP names its explicit loopback origin.
            self.send_header('Content-Security-Policy', (
                f"default-src 'none'; script-src 'unsafe-inline'; connect-src http://127.0.0.1:{self.server.server_port}/"
            ))
        elif self.path == '/counts':
            body = b'{"total":7}'
            self.server.counts_hits += 1
            self.server.opaque_origin = self.headers.get('Origin') == 'null'
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Access-Control-Allow-Origin', 'null')
        else:
            self.send_error(404)
            return
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass  # The report only needs counts and the opaque-origin check.


def load_bridge(path):
    if path is not None:
        bridge = path.read_bytes()
    else:
        with urlopen(BRIDGE_URL, timeout=15) as response:
            bridge = response.read()
    if hashlib.sha256(bridge).hexdigest() != BRIDGE_SHA256:
        raise ValueError('pagebridge.js 与 Magpie 0.1.5631 的校验值不符')
    return bridge


def run_fixture(directory, bridge, server):
    files = {
        'host.html': HOST_HTML.replace('__PLUGIN_FOLDER__', PLUGIN_FOLDER),
        'index.html': PLUGIN_HTML,
        'style.css': '#check { color: rgb(1, 2, 3) }',
        'boot.js': BOOT_SCRIPT.replace('__SERVICE_URL__', f'http://127.0.0.1:{server.server_port}'),
        'probe.m': NATIVE_SOURCE.replace('__PLUGIN_FOLDER__', PLUGIN_FOLDER),
    }
    for name, text in files.items():
        (directory / name).write_text(text, encoding='utf-8')
    (directory / 'pagebridge.js').write_bytes(bridge)
    binary = directory / 'probe'
    subprocess.run([
        'xcrun', 'clang', '-fobjc-arc', str(directory / 'probe.m'), '-framework', 'AppKit',
        '-framework', 'WebKit', '-o', str(binary),
    ], check=True, timeout=60)
    thread = threading.Thread(target=server.serve_forever)
    thread.start()
    try:
        return subprocess.run([str(binary), str(directory)], timeout=25, capture_output=True).returncode
    finally:
        server.shutdown()
        thread.join()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bridge', type=Path, help='已下载的官方 pagebridge.js，传入后全程离线运行')
    args = parser.parse_args()
    if sys.platform != 'darwin':
        parser.error('需要 macOS 的原生 WebKit')
    bridge = load_bridge(args.bridge)
    with tempfile.TemporaryDirectory() as directory, HTTPServer(('127.0.0.1', 0), Service) as server:
        server.ui_hits = server.counts_hits = 0
        server.opaque_origin = None
        code = run_fixture(Path(directory), bridge, server)
        passed = code == 0 and server.ui_hits > 0 and server.counts_hits > 0 and server.opaque_origin is True
        print(json.dumps({
            'checked_at': datetime.now().astimezone().isoformat(timespec='seconds'),
            'native_wk_exit': code,
            'bridge_sha256': BRIDGE_SHA256,
            'fixture_http_ui_hits': server.ui_hits,
            'fixture_http_counts_hits': server.counts_hits,
            'opaque_origin_at_counts': server.opaque_origin,
            'checks_passed': passed,
        }, indent=2))
        return 0 if passed else 1


if __name__ == '__main__':
    raise SystemExit(main())
