"""Sitemap release-date regression tests (no network or production writes)."""
import contextlib
import importlib.util
import io
import os
from pathlib import Path
import tempfile
import unittest
import xml.etree.ElementTree as ET

SPEC = importlib.util.spec_from_file_location(
    "sitemap_builder", Path(__file__).resolve().parents[1] / "build-sitemap.py"
)
BUILDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILDER)


class SitemapLastmodTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.previous_root = BUILDER.SITE
        BUILDER.SITE = self.root
        self.home = self.root / "index.html"
        self.loan = self.root / "loan-calculator.html"
        self.sitemap = self.root / "sitemap.xml"
        self.home.write_text('<link rel="canonical" href="https://myloanmath.com/"><a href="loan-calculator.html">Loan</a>')
        self.loan.write_text('<link rel="canonical" href="https://myloanmath.com/loan-calculator.html">')
        self.sitemap.write_bytes(
            b'<?xml version="1.0" encoding="UTF-8"?>\r\n'
            b'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\r\n'
            b'  <url><loc>https://myloanmath.com/</loc><lastmod>2026-12-25</lastmod><priority>1.0</priority></url>\r\n'
            b'  <url><loc>https://myloanmath.com/loan-calculator.html</loc><lastmod>2026-12-26</lastmod><priority>0.7</priority></url>\r\n'
            b'</urlset>\r\n'
        )

    def tearDown(self):
        BUILDER.SITE = self.previous_root
        self.temp.cleanup()

    def run_builder(self, *args):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return BUILDER.main(list(args))

    def dates(self):
        root = ET.parse(self.sitemap).getroot()
        return {row.findtext("s:loc", namespaces=BUILDER.SITEMAP_NS):
                row.findtext("s:lastmod", namespaces=BUILDER.SITEMAP_NS)
                for row in root.findall("s:url", BUILDER.SITEMAP_NS)}

    def test_checkout_mtimes_do_not_change_sitemap(self):
        original = self.sitemap.read_bytes()
        os.utime(self.home, (1900000000, 1900000000))
        os.utime(self.loan, (1900000001, 1900000001))
        self.assertEqual(self.run_builder(), 0)
        self.assertEqual(self.sitemap.read_bytes(), original)
        self.assertEqual(self.run_builder("--check"), 0)

    def test_explicit_update_only_changes_named_page(self):
        self.assertEqual(self.run_builder("--updated", "index.html", "--date", "2026-12-27"), 0)
        self.assertEqual(self.dates(), {
            "https://myloanmath.com/": "2026-12-27",
            "https://myloanmath.com/loan-calculator.html": "2026-12-26",
        })
        self.assertEqual(self.run_builder("--check"), 0)

    def test_new_url_without_verified_release_date_has_no_lastmod(self):
        self.home.write_text(self.home.read_text() + '<a href="new.html">New</a>')
        (self.root / "new.html").write_text('<link rel="canonical" href="https://myloanmath.com/new.html">')
        before = self.sitemap.read_bytes()
        self.assertEqual(self.run_builder("--check"), 1)
        self.assertEqual(self.sitemap.read_bytes(), before)
        self.assertEqual(self.run_builder(), 0)
        self.assertIn("https://myloanmath.com/new.html", self.dates())
        self.assertIsNone(self.dates()["https://myloanmath.com/new.html"])

    def test_unknown_or_excluded_page_cannot_be_stamped(self):
        (self.root / "excluded.html").write_text('<meta name="robots" content="noindex"><link rel="canonical" href="https://myloanmath.com/excluded.html">')
        original = self.sitemap.read_bytes()
        for name in ("missing.html", "excluded.html"):
            with self.assertRaises(SystemExit):
                self.run_builder("--updated", name, "--date", "2026-12-27")
            self.assertEqual(self.sitemap.read_bytes(), original)

    def test_date_and_updated_must_be_paired(self):
        for args in (("--updated", "index.html"), ("--date", "2026-12-27")):
            with self.assertRaises(SystemExit):
                self.run_builder(*args)


if __name__ == "__main__":
    unittest.main()
