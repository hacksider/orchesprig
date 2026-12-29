"""Optional ODBC bridge. Only Node supplies a statement, parameters and DSN."""
import datetime
import decimal
import json
import math
import sys
import uuid
from contextlib import closing


def scalar(value):
    if isinstance(value, (bytes, bytearray, memoryview)):
        raise ValueError("Binary values are unsupported. Select text or numeric fields.")
    if isinstance(value, (datetime.date, datetime.time)):
        return value.isoformat()
    if isinstance(value, (decimal.Decimal, uuid.UUID)):
        return str(value)
    if isinstance(value, int) and abs(value) > (2**53 - 1):
        return str(value)
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    return value


def read(request):
    try:
        import pyodbc
    except ImportError:
        return {"error": "ODBC needs a Python interpreter with pyodbc. Check ORCHESPRIG_PYTHON."}

    markers = {"postgres": ("postgres", "psqlodbc"), "mysql": ("mysql", "mariadb"),
               "sqlserver": ("sql server", "sqlserver", "msodbcsql", "freetds")}
    if request.get("checkDrivers"):
        drivers = [driver.lower() for driver in pyodbc.drivers()]
        return {"rows": [kind for kind, words in markers.items()
                         if any(word in driver for word in words for driver in drivers)]}

    names = markers[request["engine"]]
    dsn = request["dsn"]
    source = pyodbc.dataSources().get(dsn)
    if not source:
        if not any(word in driver.lower() for driver in pyodbc.drivers() for word in names):
            return {"error": "No matching ODBC driver is available to this Python interpreter. Check the driver and its bitness."}
        return {"error": "ODBC data source not found. Check the registered DSN name and its bitness."}
    if not any(word in source.lower() for word in names):
        return {"error": "This DSN uses a different database driver. Check the engine."}

    # Driver-level read-only mode is a request. Always provision a SELECT-only account.
    with closing(pyodbc.connect("DSN=" + dsn, readonly=True, autocommit=True, timeout=5)) as db:
        db.timeout = 8
        with closing(db.cursor()) as cursor:
            cursor.execute(request["sql"], *request["params"])
            rows = []
            size = 0
            for row in cursor:
                if len(rows) >= request["maxRows"]:
                    return {"error": "Too many visible database columns or rows. Narrow the scope of this connection."}
                values = [scalar(v) for v in row]
                size += len(json.dumps(values))
                if size > 900000:
                    return {"error": "Database result too large. Reduce the selected rows or columns."}
                rows.append(values)
            return {"rows": rows}


if __name__ == "__main__":
    try:
        response = read(json.loads(sys.stdin.buffer.read()))
        print(json.dumps(response, allow_nan=False))
    except Exception:
        # Driver exceptions may include sensitive connection details.
        print(json.dumps({"error": "ODBC read failed. Check the DSN, read permissions, database availability and search value type."}))
