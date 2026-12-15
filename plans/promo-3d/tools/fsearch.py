# Lists CC0 Freesound results for a query: id, downloads, duration, title, user, preview url
import sys, re, html, urllib.request, urllib.parse
q = sys.argv[1]
lic = sys.argv[2] if len(sys.argv) > 2 else 'Creative Commons 0'
url = 'https://freesound.org/search/?' + urllib.parse.urlencode({'q': q, 'f': f'license:"{lic}"', 's': 'Num downloads (most first)'})
req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
page = urllib.request.urlopen(req, timeout=30).read().decode('utf-8', 'replace')
for block in page.split('class="bw-search__result"')[1:13]:
    get = lambda k: (re.search(k + r'="([^"]*)"', block) or [None, ''])[1]
    user = (re.search(r'/people/([^/]+)/sounds/(\d+)/', block) or [None, '', ''])
    lic = (re.search(r'License: ([^"]+)', block) or [None, '?'])[1][:12]
    print(f"{user[2]:>7} dl={get('data-num-downloads'):>7} {float(get('data-duration') or 0):5.2f}s {lic} {html.unescape(get('data-title'))[:50]} | {user[1]} | {get('data-mp3').replace('-lq', '-hq')}")
