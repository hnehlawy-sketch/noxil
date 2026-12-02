#!/usr/bin/env python3
"""Unit test for the codemod: catalog route slug and external scoped packages stay, brand strings change.
Usage: python3 noxil-devops/noxil-codemod-test.py"""
import os, subprocess, tempfile, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
CODEMOD = os.path.join(HERE, 'noxil-codemod-v2.2.py')
class CodemodTest(unittest.TestCase):
    def test_catalog_slug_and_externals_kept(self):
        with tempfile.TemporaryDirectory() as d:
            def git(*a): subprocess.check_call(['git', '-C', d, *a], stdout=subprocess.DEVNULL)
            git('init', '-q')
            src = ('const a = "/plugins/openclaw/linear";\n'
                   'const b = "/ui/plugins/openclaw/linear?x=1#catalog";\n'
                   'import x from "@openclaw/uirouter";\n'
                   'const c = "OpenClaw runs openclaw";\n')
            open(os.path.join(d, 'a.test.ts'), 'w').write(src)
            git('add', '-A')
            subprocess.check_call(['python3', CODEMOD, d], stdout=subprocess.DEVNULL)
            out = open(os.path.join(d, 'a.test.ts')).read()
            self.assertIn('"/plugins/openclaw/linear"', out)
            self.assertIn('/ui/plugins/openclaw/linear?x=1#catalog', out)
            self.assertIn('@openclaw/uirouter', out)
            self.assertIn('Noxil runs noxil', out)
            subprocess.check_call(['python3', CODEMOD, d], stdout=subprocess.DEVNULL)
            self.assertEqual(out, open(os.path.join(d, 'a.test.ts')).read())  # idempotent
    def test_external_exported_identifiers_kept(self):
        with tempfile.TemporaryDirectory() as d:
            def git(*a): subprocess.check_call(['git', '-C', d, *a], stdout=subprocess.DEVNULL)
            git('init', '-q')
            src = ('import { startOpenClawCrablineAdapter, OPENCLAW_CRABLINE_DEFAULT_CHANNEL } from "@openclaw/crabline";\n'
                   'const m = await import("@openclaw/crabline");\n'
                   'm.resolveOpenClawCrablineChannelDriverSelection({});\n'
                   'const label = "OpenClaw";\n')
            open(os.path.join(d, 'b.ts'), 'w').write(src)
            git('add', '-A')
            subprocess.check_call(['python3', CODEMOD, d], stdout=subprocess.DEVNULL)
            out = open(os.path.join(d, 'b.ts')).read()
            for name in ('startOpenClawCrablineAdapter', 'OPENCLAW_CRABLINE_DEFAULT_CHANNEL', 'm.resolveOpenClawCrablineChannelDriverSelection'):
                self.assertIn(name, out)
            self.assertNotIn('Noxil' + 'Crabline', out)
            self.assertIn('@openclaw/crabline', out)
    def test_unscoped_external_subpath_and_export_kept(self):
        with tempfile.TemporaryDirectory() as d:
            def git(*a): subprocess.check_call(['git', '-C', d, *a], stdout=subprocess.DEVNULL)
            git('init', '-q')
            src = ('export { createTokenjuiceOpenClawEmbeddedExtension } from "tokenjuice/openclaw";\n'
                   'const label = "OpenClaw";\n')
            open(os.path.join(d, 'c.ts'), 'w').write(src)
            git('add', '-A')
            subprocess.check_call(['python3', CODEMOD, d], stdout=subprocess.DEVNULL)
            out = open(os.path.join(d, 'c.ts')).read()
            self.assertIn('createTokenjuiceOpenClawEmbeddedExtension', out)
            self.assertIn('"tokenjuice/openclaw"', out)
            self.assertIn('"Noxil"', out)
    def test_other_upstream_repo_links_not_pointed_at_maintainer_handle(self):
        with tempfile.TemporaryDirectory() as d:
            def git(*a): subprocess.check_call(['git', '-C', d, *a], stdout=subprocess.DEVNULL)
            git('init', '-q')
            src = ('see https://github.com/openclaw/openclaw/issues/1\n'
                   'skill https://github.com/openclaw/agent-skills/tree/main/skills/x\n'
                   'bun https://github.com/openclaw/bun\n')
            open(os.path.join(d, 'e.md'), 'w').write(src)
            git('add', '-A')
            subprocess.check_call(['python3', CODEMOD, d], stdout=subprocess.DEVNULL)
            out = open(os.path.join(d, 'e.md')).read()
            self.assertIn('https://github.com/hnehlawy-sketch/noxil/issues/1', out)
            self.assertIn('https://github.com/openclaw/agent-skills/tree/main/skills/x', out)
            self.assertIn('https://github.com/openclaw/bun', out)
            self.assertNotIn('hnehlawy-sketch/agent-skills', out)
            self.assertNotIn('hnehlawy-sketch/bun', out)
if __name__ == '__main__': unittest.main()
