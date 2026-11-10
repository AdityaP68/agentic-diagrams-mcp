// Flask-shaped package used by the Python package-root tests (imports and calls).
export const FLASK_FILES: Record<string, string> = {
  'src/flask/__init__.py': 'from .app import Flask\n',
  'src/flask/app.py': [
    'import json',
    'from . import json as flask_json',
    'from .json import dumps',
    'from flask.json import provider',
    'import os',
    'class Flask:',
    '    pass',
    '',
  ].join('\n'),
  'src/flask/helpers.py': 'from .sansio import Scaffold\nimport sys\n',
  'src/flask/sansio/__init__.py': 'class Scaffold:\n    pass\n',
  'src/flask/json/__init__.py': 'import json\ndef dumps(o):\n    return json.dumps(o)\n',
  'src/flask/json/provider.py': 'import typing\nclass Provider:\n    pass\n',
  'src/flask/json/tag.py': 'from .provider import Provider\n',
};
