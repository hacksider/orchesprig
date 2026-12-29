"""Offline protocol tests. No installed drivers or registered DSNs are used."""
import datetime
import decimal
import io
import json
from pathlib import Path
import runpy
import sys
import unittest
from unittest.mock import MagicMock, patch


BRIDGE = Path(__file__).resolve().parents[1] / "lib" / "odbc_read.py"


class BridgeTest(unittest.TestCase):
    def setUp(self):
        self.driver = MagicMock()
        self.driver.drivers.return_value = [
            "PostgreSQL Unicode(x64)", "MariaDB ODBC 3.1 Driver",
            "ODBC Driver 18 for SQL Server", "Other"
        ]
        self.driver.dataSources.return_value = {"ReadOnly": "PostgreSQL Unicode(x64)"}
        self.conn = self.driver.connect.return_value
        self.cursor = self.conn.cursor.return_value
        self.request = {"engine": "postgres", "dsn": "ReadOnly", "sql": "SELECT ?",
                        "params": ["O'Hare"], "maxRows": 2}

    def run_bridge(self, request):
        text = io.StringIO()
        stream = io.TextIOWrapper(io.BytesIO(json.dumps(request).encode()))
        with patch.dict(sys.modules, {"pyodbc": self.driver}), \
                patch("sys.stdin", stream), patch("sys.stdout", text):
            runpy.run_path(str(BRIDGE), run_name="__main__")
        return json.loads(text.getvalue())

    def test_driver_check_only_returns_supported_engine_ids(self):
        self.assertEqual(self.run_bridge({"checkDrivers": True}),
                         {"rows": ["postgres", "mysql", "sqlserver"]})
        self.driver.dataSources.assert_not_called()
        self.driver.connect.assert_not_called()

    def test_unknown_dsn_and_engine_mismatch_do_not_connect(self):
        error = self.run_bridge(dict(self.request, dsn="Unknown"))["error"]
        self.assertIn("not found", error)
        self.assertIn("different", self.run_bridge(dict(self.request, engine="mysql"))["error"])
        self.driver.drivers.return_value = []
        error = self.run_bridge(dict(self.request, dsn="Unknown"))["error"]
        self.assertIn("No matching", error)
        self.driver.connect.assert_not_called()

    def test_bound_values_and_readonly_mode(self):
        self.cursor.__iter__.return_value = [
            ("Málaga", decimal.Decimal("100.05"), 2**60, 123, datetime.date(2026, 12, 1), None)
        ]
        result = self.run_bridge(self.request)
        self.driver.connect.assert_called_once_with("DSN=ReadOnly", readonly=True, autocommit=True, timeout=5)
        self.assertEqual(self.conn.timeout, 8)
        self.cursor.execute.assert_called_once_with("SELECT ?", "O'Hare")
        self.assertEqual(result["rows"], [["Málaga", "100.05", str(2**60), 123, "2026-12-01", None]])
        self.cursor.close.assert_called_once()
        self.conn.close.assert_called_once()

    def test_row_limit_and_oversize_result_fail_without_partial_rows(self):
        self.cursor.__iter__.return_value = [(1,), (2,), (3,)]
        self.assertIn("Too many", self.run_bridge(self.request)["error"])
        self.cursor.__iter__.return_value = [("x" * 900001,)]
        self.assertIn("too large", self.run_bridge(self.request)["error"])

    def test_driver_diagnostics_do_not_leak_to_the_browser(self):
        self.cursor.execute.side_effect = RuntimeError("confidential connection information")
        error = self.run_bridge(self.request)["error"]
        self.assertIn("ODBC read failed", error)
        self.assertNotIn("confidential", error)
        self.conn.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
