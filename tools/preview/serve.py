import http.server,os,re,sys
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_GET(self):
        rng=self.headers.get('Range'); path=self.translate_path(self.path.split('?')[0])
        if not rng or not os.path.isfile(path): return super().do_GET()
        size=os.path.getsize(path); m=re.match(r'bytes=(\d*)-(\d*)',rng); a=int(m[1] or 0); z=int(m[2]) if m[2] else size-1
        self.send_response(206); self.send_header('Content-Type',self.guess_type(path)); self.send_header('Accept-Ranges','bytes')
        self.send_header('Content-Range',f'bytes {a}-{z}/{size}'); self.send_header('Content-Length',str(z-a+1)); self.end_headers()
        with open(path,'rb') as f:
            f.seek(a)
            try: self.wfile.write(f.read(z-a+1))
            except (BrokenPipeError,ConnectionResetError): pass
os.chdir(sys.argv[1]); http.server.ThreadingHTTPServer(('127.0.0.1',8765),H).serve_forever()
