#!/usr/bin/env python3
"""HTTP helper cho gisHue (geodatas). Tránh TLS lỗi của Node/curl schannel trên một số path."""
import json
import ssl
import sys
import urllib.error
import urllib.request

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE


def main():
    if len(sys.argv) < 2:
        print("usage: gishue-http.py <url>", file=sys.stderr)
        return 2
    url = sys.argv[1]
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0",
            "Accept": "application/json,text/plain,*/*",
        },
    )
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=60) as res:
            body = res.read()
            sys.stdout.buffer.write(body)
            return 0
    except Exception as err:
        print(json.dumps({"error": str(err)}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
