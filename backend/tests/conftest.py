import os
import tempfile

library = tempfile.TemporaryDirectory()
os.environ["MANGA_HOME"] = library.name
os.environ.pop("MANGA_TOKEN", None)
os.environ["MANGA_WHISPER"] = "off"
