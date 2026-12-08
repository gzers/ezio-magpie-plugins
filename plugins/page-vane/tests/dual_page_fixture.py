"""Three synthetic upstream responses for the real Magpie routing-page comparison.

The Node browser driver receives the fixture origin as VANE_HOST_FIXTURE.control.
POST /case/first and /case/fallback complete a real gateway request; /case/stream
returns while content is still arriving. POST /case/release ends that stream.
Each response identifies the same Magpie route as numeric id and base36 requestId.
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import blake2s
import json
import threading
import time
from http.server import BaseHTTPRequestHandler
from urllib.request import Request, urlopen


MODELS = {
    'first': 'primary/first-model',
    'fallback': 'group/review-fallback',
    'stream': 'primary/stream-model',
}
LEDGER = '/v1/magpie/usage/requests?period=last:24h&via=through&computer=this&limit=100'


def setup_commands(port):
    def provider(name, models):
        return ['provider', 'add', name, f'url=http://127.0.0.1:{port}/{name}/v1',
                f'key=test-{name}', f'models={models}']
    return [provider('primary', 'first-model,stream-model'), provider('refusing', 'reject-model'),
            provider('standby', 'second-model'), ['group', 'add', 'review-fallback',
            'models=refusing/reject-model,standby/second-model', 'routing=order', 'stays=off']]


def base36(number):
    digits = '0123456789abcdefghijklmnopqrstuvwxyz'
    encoded = ''
    while number:
        number, digit = divmod(number, 36)
        encoded = digits[digit] + encoded
    return encoded or '0'


class Controller:
    def __init__(self, gateway):
        self.gateway = gateway
        self.release = threading.Event()
        self.streaming = threading.Event()
        self.executor = ThreadPoolExecutor(max_workers=1)
        self.future = None
        self.stream_id = None
        self.used = set()

    def close(self):
        self.release.set()
        self.executor.shutdown(wait=True)

    def read(self, path):
        with urlopen(self.gateway + path, timeout=5) as response:
            return json.load(response)

    def send_request(self, case):
        model = MODELS[case]
        payload = {'model': model, 'messages': [{'role': 'user', 'content': 'routing comparison ' + case}],
                   'stream': case == 'stream'}
        if case == 'stream':
            payload['stream_options'] = {'include_usage': True}
        req = Request(self.gateway + '/v1/chat/completions', json.dumps(payload).encode(),
                      {'Content-Type': 'application/json', 'User-Agent': 'codex_cli_rs/0.1'})
        with urlopen(req, timeout=120) as response:
            body = response.read()
            if case == 'stream':
                assert b'[DONE]' in body
            else:
                assert json.loads(body)['choices'][0]['message']['content']

    def wait_route(self, previous, complete):
        deadline = time.monotonic() + 12
        while time.monotonic() < deadline:
            routes = self.read('/v1/magpie/trace?after=0').get('routes') or []
            new = [route for route in routes if route['id'] not in previous]
            if len(new) > 1:
                raise RuntimeError('Unexpected concurrent routes in isolated profile')
            if new and bool(new[0].get('done')) == complete:
                rid = new[0]['id']
                if not complete or any(r.get('route_id') == rid for r in self.read(LEDGER).get('rows') or []):
                    return new[0]
            time.sleep(.075)
        raise RuntimeError('Magpie did not report the expected route/ledger phase')

    def trigger(self, case):
        if case in self.used:
            raise ValueError('Run each case once per isolated profile')
        self.used.add(case)
        if case == 'release':
            if self.stream_id is None:
                raise ValueError('Open the stream before release')
            self.release.set()
            self.future.result(timeout=12)
            route = self.wait_route(self.previous, True)
            assert route['id'] == self.stream_id
            model = MODELS['stream']
        else:
            model = MODELS[case]
            previous = {row['id'] for row in self.read('/v1/magpie/trace?after=0').get('routes') or []}
            if case == 'stream':
                self.future = self.executor.submit(self.send_request, case)
                if not self.streaming.wait(timeout=12):
                    if self.future.done():
                        self.future.result()
                    raise RuntimeError('First upstream chunks did not arrive')
                route = self.wait_route(previous, False)
                self.previous, self.stream_id = previous, route['id']
            else:
                self.send_request(case)
                route = self.wait_route(previous, True)
        return {'id': route['id'], 'requestId': base36(route['id']), 'model': model}


class DualPageVendor(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply_json(self, status, body):
        content = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        names = {'primary': ['first-model', 'stream-model'], 'standby': ['second-model'], 'refusing': ['reject-model']}
        provider = self.path.split('/')[1]
        self.reply_json(200, {'object': 'list', 'data': [{'id': name, 'object': 'model'} for name in names.get(provider, [])]})

    def do_POST(self):
        if self.path.startswith('/case/'):
            try:
                result = self.server.controller.trigger(self.path.split('/')[-1])
            except Exception as error:
                return self.reply_json(500, {'error': str(error)})
            return self.reply_json(200, result)
        data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if self.path.startswith('/refusing/'):
            time.sleep(.16)
            return self.reply_json(429, {'error': {'type': 'rate_limit_error', 'message': 'Synthetic route limit'}})
        if data.get('stream'):
            return self.stream()
        first = data['model'] == 'first-model'
        time.sleep(.3 if first else .46)
        prompt, output = (31, 17) if first else (63, 29)
        return self.reply_json(200, {'id': 'comparison', 'object': 'chat.completion',
            'model': 'first-served' if first else 'second-model',
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'fixture success'}, 'finish_reason': 'stop'}],
            'usage': {'prompt_tokens': prompt, 'completion_tokens': output, 'total_tokens': prompt + output,
                      'prompt_tokens_details': {'cached_tokens': 7 if first else 0}}})

    def stream(self):
        controller = self.server.controller
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        time.sleep(.25)
        def send(choices, usage=None):
            chunk = {'id': 'comparison-stream', 'object': 'chat.completion.chunk', 'model': 'stream-model', 'choices': choices}
            if usage:
                chunk['usage'] = usage
            self.wfile.write(b'data: ' + json.dumps(chunk).encode() + b'\n\n')
            self.wfile.flush()
        frames = 0
        deadline = time.monotonic() + 115
        while time.monotonic() < deadline:
            # Distinct content keeps the real gateway's loop detector from ending a long-lived test stream.
            text = 'sample ' * 6 + blake2s(str(frames).encode(), digest_size=12).hexdigest() + ' '
            send([{'index': 0, 'delta': {'content': text}, 'finish_reason': None}])
            frames += 1
            if frames >= 4:
                controller.streaming.set()
            if controller.release.wait(.25):
                break
        if not controller.release.is_set():
            raise TimeoutError('Browser did not release the synthetic stream')
        send([{'index': 0, 'delta': {}, 'finish_reason': 'stop'}])
        send([], {'prompt_tokens': 11, 'completion_tokens': 10 * frames, 'total_tokens': 11 + 10 * frames})
        self.wfile.write(b'data: [DONE]\n\n')
        self.wfile.flush()
