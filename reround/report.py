"""Build a standalone report; browser assets are bundled into the output."""

from importlib.resources import files
import json


def render_html(review):
    assets = files("reround") / "web"
    page = (assets / "index.html").read_text(encoding="utf-8")
    page = page.replace("/* STYLE */", (assets / "style.css").read_text(encoding="utf-8"))
    page = page.replace("/* CONTROLLER */", (assets / "app.js").read_text(encoding="utf-8"))
    page = page.replace("__MOTION_NOTICE__", (assets / "motion-license.txt").read_text(encoding="utf-8"))
    payload = json.dumps(review, ensure_ascii=True, separators=(",", ":")).replace("<", "\\u003c")
    return page.replace("__REVIEW_DATA__", payload)
