"""The asset provenance registry (assets/PROVENANCE.json, ASSET_POLICY.md): it follows its schema,
and every picture, sound, video and font committed under static/ and docs/ has an entry, so no
asset lands without saying where it came from and what is known about its rights."""
import fnmatch
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REGISTRY = ROOT / "assets" / "PROVENANCE.json"
SCHEMA = ROOT / "assets" / "provenance.schema.json"
# What counts as an asset: anything that is not code or text.
ASSET_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".bm2", ".mp4", ".webm",
                  ".woff", ".woff2", ".ttf", ".otf", ".wav", ".wa2", ".ogg", ".mp3", ".lvl", ".lvz"}
ASSET_ROOTS = ("static", "docs")

TYPES = {"object": dict, "array": list, "string": str, "integer": int, "null": type(None)}


def validate(value, schema, root, where="$"):
    """The part of JSON Schema the registry's schema uses: $ref into $defs, type (one or a list),
    const, enum, required, properties, additionalProperties false, items, minItems, minLength,
    pattern. Returns a list of problems."""
    if "$ref" in schema:
        name = schema["$ref"].removeprefix("#/$defs/")
        return validate(value, root["$defs"][name], root, where)
    errs = []
    if "type" in schema:
        kinds = schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
        if not any(isinstance(value, TYPES[k]) and not (k == "integer" and isinstance(value, bool)) for k in kinds):
            return [f"{where}: should be {' or '.join(kinds)}"]
    if "const" in schema and value != schema["const"]:
        errs.append(f"{where}: should be {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        errs.append(f"{where}: {value!r} is not one of {schema['enum']}")
    if isinstance(value, str):
        if len(value) < schema.get("minLength", 0):
            errs.append(f"{where}: empty")
        if "pattern" in schema and not re.search(schema["pattern"], value):
            errs.append(f"{where}: {value!r} does not match {schema['pattern']}")
    if isinstance(value, list):
        if len(value) < schema.get("minItems", 0):
            errs.append(f"{where}: needs at least {schema['minItems']} items")
        for i, item in enumerate(value):
            errs += validate(item, schema.get("items", {}), root, f"{where}[{i}]")
    if isinstance(value, dict):
        props = schema.get("properties", {})
        errs += [f"{where}: missing {k}" for k in schema.get("required", []) if k not in value]
        if schema.get("additionalProperties") is False:
            errs += [f"{where}: unknown field {k}" for k in value if k not in props]
        for k, v in value.items():
            if k in props:
                errs += validate(v, props[k], root, f"{where}.{k}")
    return errs


def covers(pattern: str, path: str) -> bool:
    """A registry path covers a repository path: a directory ends in /, otherwise a glob."""
    if pattern.endswith("/"):
        return path.startswith(pattern)
    return fnmatch.fnmatchcase(path, pattern)


def repo_files():
    return [p.relative_to(ROOT).as_posix() for p in ROOT.rglob("*")
            if p.is_file() and ".git" not in p.parts and "node_modules" not in p.parts
            and not p.relative_to(ROOT).as_posix().startswith(("dist/", ".cache/"))]


# AI services whose output the maintainer has decided how to offer (ASSET_POLICY.md, "Decided services"):
# the service's name as an entry's creator.note gives it, and the one licence its output is offered under.
DECIDED_AI_SERVICES = {"pixellab": "CC-BY-4.0"}


def licence_problems(e: dict) -> list[str]:
    """What is wrong with an entry's licence fields for its status and category (ASSET_POLICY.md)."""
    lic, errs = e["licence"], []
    if lic["status"] == "project" and not lic["spdx"]:
        errs.append("project work names its licence")
    if lic["status"] in ("project", "licensed"):
        if not lic["evidence"]:
            errs.append("a licence says where it is documented")
    elif lic["spdx"] is not None:
        errs.append("unverified or unknown rights are never given a licence")
    if e["category"] == "ai-generated":
        note = (e["creator"].get("note") or "").lower()
        if lic["status"] not in ("licensed", "unverified", "unknown"):
            errs.append("AI-generated art is not labelled the project's by default")
        if not note:
            errs.append("AI-generated art names the service and model that made it")
        if lic["status"] == "licensed":
            decided = [svc for svc in DECIDED_AI_SERVICES if svc in note]
            if not decided:
                errs.append("only a decided AI service's output is licensed (ASSET_POLICY.md, \"Decided services\")")
            elif lic["spdx"] != DECIDED_AI_SERVICES[decided[0]]:
                errs.append(f"{decided[0]} output is offered under {DECIDED_AI_SERVICES[decided[0]]} only")
            if "Decided services" not in (lic["evidence"] or ""):
                errs.append("a licensed AI-generated entry points at the decision (ASSET_POLICY.md, \"Decided services\")")
    if e["category"] in ("original-developer", "historical-community") and lic["status"] == "project":
        errs.append("historical art is never the project's own")
    return errs


class ProvenanceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.schema = json.loads(SCHEMA.read_text("utf-8"))
        cls.registry = json.loads(REGISTRY.read_text("utf-8"))
        cls.entries = cls.registry["entries"]
        cls.files = repo_files()

    def test_follows_the_schema(self):
        self.assertEqual(validate(self.registry, self.schema, self.schema), [])

    def test_ids_are_unique_and_links_resolve(self):
        ids = [e["id"] for e in self.entries]
        self.assertEqual(len(ids), len(set(ids)), "duplicate ids")
        for e in self.entries:
            for other in e.get("derived_from", []):
                self.assertIn(other, ids, f"{e['id']}: derived_from {other} is not an entry")

    def test_licence_fields_agree_with_status(self):
        for e in self.entries:
            with self.subTest(e["id"]):
                self.assertEqual(licence_problems(e), [])

    def test_ai_generated_art_is_not_licensed_by_default(self):
        base = {"id": "x", "category": "ai-generated", "creator": {"alias": None, "note": "PixelLab, 2026-12-11"},
                "licence": {"status": "unverified", "spdx": None, "evidence": None}}
        self.assertEqual(licence_problems(base), [])
        as_cc0 = json.loads(json.dumps(base))
        as_cc0["licence"] = {"status": "project", "spdx": "CC0-1.0", "evidence": "made by us"}
        self.assertTrue(licence_problems(as_cc0), "AI-generated art labelled CC0 as the project's own")
        unnamed = json.loads(json.dumps(base))
        del unnamed["creator"]["note"]
        self.assertTrue(licence_problems(unnamed), "AI-generated art that doesn't name its service")

    def test_pixellab_output_is_cc_by_and_other_services_are_undecided(self):
        decision = 'ASSET_POLICY.md, "Decided services": PixelLab'
        pixellab = {"id": "x", "category": "ai-generated", "creator": {"alias": None, "note": "PixelLab, 2026-12-11"},
                    "licence": {"status": "licensed", "spdx": "CC-BY-4.0", "evidence": decision}}
        self.assertEqual(licence_problems(pixellab), [])
        as_cc0 = json.loads(json.dumps(pixellab))
        as_cc0["licence"]["spdx"] = "CC0-1.0"
        self.assertTrue(licence_problems(as_cc0), "PixelLab output under another licence than the decided one")
        no_record = json.loads(json.dumps(pixellab))
        no_record["licence"]["evidence"] = "PixelLab's terms"
        self.assertTrue(licence_problems(no_record), "licensed without pointing at the decision")
        other = json.loads(json.dumps(pixellab))
        other["creator"]["note"] = "Another image service, 2026-12-11"
        self.assertTrue(licence_problems(other), "an undecided service's output marked licensed")
        other["licence"] = {"status": "unverified", "spdx": None, "evidence": "its terms"}
        self.assertEqual(licence_problems(other), [])

    def test_repository_paths_exist(self):
        for e in self.entries:
            if e["location"] == "repository":
                for pattern in e["paths"]:
                    with self.subTest(e["id"], path=pattern):
                        self.assertTrue(any(covers(pattern, f) for f in self.files), "matches no file")
            elif e["location"] == "build-input":
                for pattern in e["paths"]:
                    self.assertTrue(pattern.startswith("dist/"), f"{e['id']}: {pattern} is not a dist/ path")

    def test_every_committed_asset_has_an_entry(self):
        patterns = [p for e in self.entries if e["location"] == "repository" for p in e["paths"]]
        missing = [f for f in self.files
                   if f.startswith(tuple(r + "/" for r in ASSET_ROOTS)) and Path(f).suffix.lower() in ASSET_SUFFIXES
                   and not any(covers(p, f) for p in patterns)]
        self.assertEqual(missing, [], "add these to assets/PROVENANCE.json (see ASSET_POLICY.md)")

    def test_the_classic_tilesets_agree_with_the_style_list(self):
        # Every classic source sheet the style list uses has a public entry with the same checksum and the
        # text it carries, and every sheet the build can copy has an entry made from exactly those sources.
        styles = json.loads((ROOT / "tools" / "classic-styles.json").read_text("utf-8"))
        by_id = {e["id"]: e for e in self.entries}
        source_ids = {}
        for name, src in styles["sources"].items():
            eid = f"classic-original-{src['year']}-{name[4:8]}"
            source_ids[name] = eid
            with self.subTest(name):
                self.assertIn(eid, by_id)
                e = by_id[eid]
                self.assertEqual(e["category"], "historical-community")
                self.assertEqual([f["sha256"] for f in e["files"]], [src["sha256"]])
                for t in src["text"]:
                    self.assertIn(t["text"], e["creator"]["note"])
        for sheet in styles["sheets"]:
            with self.subTest(sheet["id"]):
                e = by_id.get(f"classic-sheet-{sheet['id']}")
                self.assertIsNotNone(e)
                self.assertEqual(e["location"], "build-input")
                self.assertEqual(e["licence"]["status"], "unverified")
                self.assertEqual(sorted(e["derived_from"]), sorted({source_ids[st["source"]] for st in sheet["styles"]}))

    def test_the_validator_catches_mistakes(self):
        bad = json.loads(json.dumps(self.registry))
        bad["entries"][0]["category"] = "public-domain"
        del bad["entries"][0]["source"]
        bad["entries"][0]["extra"] = 1
        errs = validate(bad, self.schema, self.schema)
        self.assertEqual(len(errs), 3, errs)


if __name__ == "__main__":
    unittest.main()
