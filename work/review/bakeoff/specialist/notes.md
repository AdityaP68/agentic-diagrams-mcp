# Specialist local tools on the code scenarios

- `code-request-path` (Flask, entry `Flask.wsgi_app`): `~/review-tools/py/bin/code2flow ~/trial-repos/flask/src/flask --target-function Flask.wsgi_app --upstream-depth 0 --downstream-depth 3 --output request-path.dot`, rendered with `render.mjs` (Graphviz WASM): `request-path.dot.png`, 3869 x 2021, 34 edges. Readable: grouped by file and class, line numbers on every node, a legend (regular, trunk, leaf), one colour per caller. Warnings: "Duplicate group name 'app'" (two files called app: `app.py` and `sansio/app.py` are drawn as two "File: app" boxes). Not judged on the questions (one picture only); used as a reference in the market comparison.
- `code-class-model` (petclinic, Java): no local specialist installed (pyreverse is Python only; PlantUML jar declined).
- `code-compose-stack`: no local specialist installed (kompose needs a binary download).
