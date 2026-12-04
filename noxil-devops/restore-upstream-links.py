#!/usr/bin/env python3
"""Restore upstream link targets the codemod rewrote: github.com/hnehlawy-sketch/<repo> -> github.com/openclaw/<upstream repo>
for every repo name except the real Noxil repo. Usage: restore-links.py <repo> [--dry-run]"""
import re, subprocess, sys, json, collections
repo = sys.argv[1]; dry = '--dry-run' in sys.argv
KEEP_NAMES = {'noxil', 'noxil.git', 'noxil.invalid', '', 'repo', '..', 'destination-', 'noxilorg.git'}
TEST_RX = re.compile(r'(\.test\.|\.test-support\.|/e2e/|^test/|/test/|__tests__|fixtures/)')
RX = re.compile(r'github\.com/hnehlawy-sketch/([A-Za-z0-9._-]*)')
def up(n):
    return n.replace('noxil', 'openclaw').replace('noxhub', 'clawhub')
files = subprocess.check_output(['git', '-C', repo, 'grep', '-I', '-l', 'github.com/hnehlawy-sketch/'], text=True).split()
counts = collections.Counter(); changed = 0; samples = {}
for f in files:

    if '--tests' not in sys.argv and TEST_RX.search(f): continue   # test files handled in a separate commit
    p = repo + '/' + f
    s = open(p, encoding='utf-8', errors='surrogateescape').read()
    def sub(m):
        n = m.group(1)
        if n in KEEP_NAMES: return m.group(0)
        t = up(n); counts[(n, t)] += 1
        samples.setdefault(n, (f, m.group(0), 'github.com/openclaw/' + t))
        return 'github.com/openclaw/' + t
    n = RX.sub(sub, s)
    if n != s:
        changed += 1
        if not dry: open(p, 'w', encoding='utf-8', errors='surrogateescape').write(n)
print('files changed:', changed, 'rewrites:', sum(counts.values()))
for (n, t), c in sorted(counts.items(), key=lambda x: -x[1]): print(c, n, '->', t)
for n, (f, a, b) in list(samples.items())[:6]: print('SAMPLE', f, a, '=>', b)
