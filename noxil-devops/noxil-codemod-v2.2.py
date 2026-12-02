#!/usr/bin/env python3
"""v2 (devops): keeps external @openclaw/* npm packages. Deterministic OpenClaw -> Noxil string/path codemod. Strings and file names only, no design.
Usage: python3 noxil-codemod.py /path/to/repo [--dry-run]
Idempotent: running twice changes nothing the second time.
"""
import os, subprocess, sys, re
repo = os.path.abspath(sys.argv[1]); dry = '--dry-run' in sys.argv
KEEP = {'LICENSE', 'THIRD_PARTY_NOTICES.md', 'NOTICE'}          # attribution kept verbatim (MIT)
KEEP_PREFIX = ('CHANGELOG',)                                      # upstream history stays as is
PRE = [  # specific first
 ('github.com/openclaw/openclaw', 'github.com/hnehlawy-sketch/noxil'),
 ('clawdbot', 'noxil'), ('Clawdbot', 'Noxil'), ('CLAWDBOT', 'NOXIL'),
 ('moltbot', 'noxil'), ('Moltbot', 'Noxil'), ('MOLTBOT', 'NOXIL'),
 ('ClawHub', 'NoxHub'), ('clawhub', 'noxhub'), ('CLAWHUB', 'NOXHUB'),
 ('OpenClaw', 'Noxil'), ('Openclaw', 'Noxil'), ('openClaw', 'noxil'), ('clawHub', 'noxHub'), ('openclaw', 'noxil'), ('OPENCLAW', 'NOXIL'),
 ('Noxil Foundation', 'Noxil'), ('noxil.bot', 'noxil.invalid'), ('my-noxil.fly.dev', 'my-noxil.example'), ('noxil.org', 'noxil.invalid'), ('noxil.ai', 'noxil.invalid'), ('noxhub.ai', 'noxhub.invalid'),
 ('\U0001F99E', '\U0001F319'),   # lobster emoji -> crescent moon (placeholder, identity is frontend's call)
]
import json
# v2: external npm packages under the upstream scopes keep their real names. Only workspace-local
# packages (every package.json name found in this repo) are renamed.
_files0 = subprocess.check_output(['git', '-C', repo, 'ls-files', '-z']).decode('utf-8', 'surrogateescape').split('\0')
WS = set()
for _f in _files0:
    if _f.endswith('package.json'):
        try: _n = json.load(open(os.path.join(repo, _f))).get('name', '')
        except Exception: continue
        _m = re.match(r'@(?:openclaw|noxil)/(.+)$', _n or '')
        if _m: WS.add(_m.group(1))
SCOPED = re.compile(r'@(openclaw|clawdbot|moltbot|noxil)(/|__)([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)')
# v2.3: upstream npm packages we republish under upstream scopes are NEVER renamed, even if a
# workspace package happens to share the base name. Covers platform-binary and alias suffixes.
EXTERNALS = ('fs-safe', 'proc-safe', 'proxyline', 'crabline', 'libterminal', 'uirouter', 'lobster', 'iroh-node')
def _is_external(name):
    return any(name == e or name.startswith(e + '-') or name.startswith(e + '.') for e in EXTERNALS)
# v2.4: the readable plugin-catalog route slug /plugins/openclaw/<name> is the unchanged upstream
# catalog identity (its id is base64 of "@openclaw/<name>", which the codemod cannot rewrite), so it is
# never renamed. Without this, route fixtures say /plugins/noxil/... while the code emits openclaw.
CATALOG_SLUG = re.compile(r'plugins/openclaw/(?=[A-Za-z0-9_%.-])')
# v2.5: identifiers EXPORTED by an external package (e.g. createOpenClawCrablineX from @openclaw/crabline)
# are never renamed. In any file that references an external package specifier, compound identifiers containing
# OpenClaw/OPENCLAW stay as they are (they are the external API). Standalone brand words are still renamed. Without this the codemod renamed imports the package cannot export.
EXT_SPEC = re.compile(r'''["']@(?:openclaw|clawdbot)/(?:%s)[^"']*["']''' % '|'.join(re.escape(e) for e in EXTERNALS))
EXT_IDENT = re.compile(r'\b[A-Za-z0-9]+_?(?:OpenClaw|OPENCLAW)[A-Za-z0-9_]*\b|\b(?:OpenClaw|OPENCLAW)_?[A-Za-z0-9][A-Za-z0-9_]*\b')
# v2.6: unscoped external packages keep their upstream subpath and export names too (tokenjuice@0.11.2
# exports "./openclaw" and createTokenjuiceOpenClawEmbeddedExtension; renaming either broke the plugin load).
EXT_PLAIN_SPEC = re.compile(r'''["'](?:tokenjuice/openclaw)["']''')
# v2.7: links to OTHER upstream repos (github.com/openclaw/<repo>) stay upstream links. v2.6 and earlier rewrote
# them to github.com/<maintainer-handle>/<repo>, which are repos that do not exist. Only the main repo URL
# (github.com/openclaw/openclaw, handled in PRE) moves to the Noxil repo.
GH_UPSTREAM = re.compile(r'github\.com/openclaw/(?!openclaw(?![A-Za-z0-9_-]))[A-Za-z0-9._-]+')
URLHOST = re.compile(r'(https?://(?:[A-Za-z0-9-]+\.)*(?:noxil|noxhub))\.(?:bot|dev|ai|org|com|app|io|net|sh|xyz|cloud|chat|co)\b')
def conv(s):
    prot = []
    has_ext = bool(EXT_SPEC.search(s) or EXT_PLAIN_SPEC.search(s))
    def hold(m):
        if _is_external(m.group(3)):
            prot.append(m.group(0)); return '\x00%d\x00' % (len(prot) - 1)
        if m.group(1) in ('openclaw', 'noxil') and (m.group(3) in WS or m.group(3).split('.')[0] in WS):
            return m.group(0)
        prot.append(m.group(0)); return '\x00%d\x00' % (len(prot) - 1)
    s = SCOPED.sub(hold, s)
    if has_ext:
        s = EXT_IDENT.sub(lambda m: (prot.append(m.group(0)), '\x00%d\x00' % (len(prot) - 1))[1], s)
    s = EXT_PLAIN_SPEC.sub(lambda m: (prot.append(m.group(0)), '\x00%d\x00' % (len(prot) - 1))[1], s)
    s = GH_UPSTREAM.sub(lambda m: (prot.append(m.group(0)), '\x00%d\x00' % (len(prot) - 1))[1], s)
    s = CATALOG_SLUG.sub(lambda m: (prot.append(m.group(0)), '\x00%d\x00' % (len(prot) - 1))[1], s)
    for a, b in PRE: s = s.replace(a, b)
    # v2.1: any URL host that ends in noxil/noxhub plus a real TLD becomes .invalid (we own none of them).
    s = URLHOST.sub(lambda m: m.group(1) + '.invalid', s)
    for i, t in enumerate(prot): s = s.replace('\x00%d\x00' % i, t)
    return s
def kept(path):
    b = os.path.basename(path)
    return b in KEEP or b.startswith(KEEP_PREFIX)
files = subprocess.check_output(['git', '-C', repo, 'ls-files', '-z']).decode('utf-8', 'surrogateescape').split('\0')
files = [f for f in files if f]
changed = 0
for f in files:
    p = os.path.join(repo, f)
    if kept(f) or not os.path.isfile(p) or os.path.islink(p): continue
    try: raw = open(p, 'rb').read()
    except OSError: continue
    if b'\0' in raw[:8192]: continue
    try: s = raw.decode('utf-8')
    except UnicodeDecodeError: continue
    n = conv(s)
    if n != s:
        changed += 1
        if not dry: open(p, 'wb').write(n.encode('utf-8'))
print('content files changed:', changed)
# rename paths (deepest first)
moves = 0
files = subprocess.check_output(['git', '-C', repo, 'ls-files', '-z']).decode('utf-8', 'surrogateescape').split('\0')
for f in sorted((x for x in files if x), key=lambda x: -x.count('/')):
    if not os.path.lexists(os.path.join(repo, f)): continue
    nf = '/'.join(conv(seg) for seg in f.split('/'))
    if nf != f:
        moves += 1
        if not dry:
            os.makedirs(os.path.dirname(os.path.join(repo, nf)) or repo, exist_ok=True)
            os.rename(os.path.join(repo, f), os.path.join(repo, nf))
if not dry: subprocess.check_call(['git','-C',repo,'add','-A'])
print('paths renamed:', moves)
