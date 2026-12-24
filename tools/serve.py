"""本機預覽伺服器。POST /save/<檔名> 會把 render.html 產生的圖存進 img/。只在自己電腦上使用。"""
import http.server,os,re
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s,*a,**k):super().__init__(*a,directory=ROOT,**k)
    def end_headers(s):s.send_header('Cache-Control','no-store');super().end_headers()
    def log_message(s,*a):pass
    def do_POST(s):
        m=re.fullmatch(r'/save/([a-z0-9-]+\.(?:jpg|webp|png))',s.path)
        if not m:s.send_error(400);return
        data=s.rfile.read(int(s.headers['Content-Length']))
        with open(os.path.join(ROOT,'img',m[1]),'wb') as f:f.write(data)
        s.send_response(200);s.end_headers();s.wfile.write(b'ok')
if __name__=='__main__':http.server.ThreadingHTTPServer(('127.0.0.1',8765),H).serve_forever()
