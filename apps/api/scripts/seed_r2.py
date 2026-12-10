import pathlib
import subprocess
import sys
import tempfile

FIXTURES = [
    (
        "seed/policy-handbook-v2.pdf",
        b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n",
        "application/pdf",
    ),
    (
        "seed/receipt-taxi.png",
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0\x00\x00\x03\x01\x01\x00\xc9\xfe\x92\xef\x00\x00\x00\x00IEND\xaeB`\x82",
        "image/png",
    ),
]


def main() -> None:
    mode = "--remote" if "--remote" in sys.argv else "--local"
    with tempfile.TemporaryDirectory() as tmp:
        for key, payload, content_type in FIXTURES:
            path = pathlib.Path(tmp) / pathlib.Path(key).name
            path.write_bytes(payload)
            subprocess.run(
                [
                    "uv",
                    "run",
                    "pywrangler",
                    "r2",
                    "object",
                    "put",
                    f"workforce-files/{key}",
                    "--file",
                    str(path),
                    "--content-type",
                    content_type,
                    mode,
                ],
                check=True,
            )


if __name__ == "__main__":
    main()
