from hosted import ThreadingHTTPServer, Vendor
ThreadingHTTPServer(('127.0.0.1', 34991), Vendor).serve_forever()
