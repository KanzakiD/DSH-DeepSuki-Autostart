"""Run DeepSuki's bundled trial launcher headlessly, under the DSH plugin."""
from pathlib import Path
import runpy
import sys
import webbrowser


def main():
    root = Path(sys.argv[1]).resolve()
    # run_trial.py opens a browser tab for manual launches. The DSH plugin is
    # already a UI for the stack, so keep automatic starts quiet.
    webbrowser.open = lambda *args, **kwargs: True
    sys.argv = [str(root / "run_trial.py")]
    runpy.run_path(str(root / "run_trial.py"), run_name="__main__")


if __name__ == "__main__":
    main()
