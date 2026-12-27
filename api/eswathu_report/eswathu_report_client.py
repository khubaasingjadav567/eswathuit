"""Typed, zero-dependency Python client for the eSwathu Core Report API.

Reverse-engineered from:
    https://eswathu.karnataka.gov.in/eswathu_core_report/
Backend API base URL:
    https://eswathu.karnataka.gov.in/eswathu_report_api/api

All endpoints are public (HTTP 200 JSON / XLSX / PDF, Access-Control-Allow-Origin: *).
No API keys, cookies, CSRF tokens, or CAPTCHAs are required.

Usage:
    from eswathu_report_client import ESWathuReportClient

    client = ESWathuReportClient()
    districts = client.get_districts()
    summary = client.report2.summary()
    bsk = client.report22.geo(division_code=1)

CLI usage:
    python eswathu_report_client.py divisions
    python eswathu_report_client.py districts
    python eswathu_report_client.py report2-summary
    python eswathu_report_client.py report4-districts
    python eswathu_report_client.py report8-districts
    python eswathu_report_client.py report10-divisions
    python eswathu_report_client.py report21-geo
    python eswathu_report_client.py report22-geo --division-code 1
    python eswathu_report_client.py report8-export --out report8.xlsx
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Literal

DEFAULT_BASE_URL = "https://eswathu.karnataka.gov.in/eswathu_report_api/api"
DEFAULT_TIMEOUT = 60.0

PropertyFormLabel = Literal["11A", "11B"]
PeriodKey = Literal["before", "after"]
ExportFormat = Literal["xlsx", "pdf"]
BhuGuaranteeGroup = Literal["gramathana", "form11A", "form11B", "total"]
BhuGuaranteeColumn = Literal["received", "approvedNew", "approvedOld", "rejectedNew", "inProgress"]
BskColumn = Literal["received", "approved", "printed", "reprinted"]
StatusReportColumn = Literal[
    "propertiesApplied",
    "propertiesPending",
    "propertiesRejected",
    "propertiesApproved",
    "inNoticePeriod",
    "pendingAtGpSecForDishank",
    "dishankSurveyPending",
    "dishankDonePendingAtGpSec",
    "mojiniSurveyPending",
    "mojiniSurveyCompleted",
    "pendingAtPDO",
    "pendingAtEO",
    "pendingAtPdoForDigitalSigning",
]


class ESWathuAPIError(RuntimeError):
    """Raised when an HTTP request to the eSwathu Report API fails."""

    def __init__(self, message: str, *, url: str, status: int | None = None) -> None:
        super().__init__(message)
        self.url = url
        self.status = status


def _build_query(params: dict[str, Any]) -> str:
    clean: dict[str, str] = {}
    for key, value in params.items():
        if value is None or value == "":
            continue
        if isinstance(value, bool):
            clean[key] = "true" if value else "false"
        else:
            clean[key] = str(value)
    return urllib.parse.urlencode(clean)


class _Transport:
    def __init__(self, base_url: str, timeout: float, user_agent: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.user_agent = user_agent

    def _url(self, path: str, params: dict[str, Any] | None = None) -> str:
        qs = _build_query(params or {})
        url = f"{self.base_url}{path}"
        return f"{url}?{qs}" if qs else url

    def get_json(self, path: str, params: dict[str, Any] | None = None) -> Any:
        url = self._url(path, params)
        req = urllib.request.Request(
            url,
            headers={
                "Accept": "application/json",
                "User-Agent": self.user_agent,
            },
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw)
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")[:500]
            raise ESWathuAPIError(
                f"HTTP {exc.code} for {path}: {body or exc.reason}",
                url=url,
                status=exc.code,
            ) from exc
        except urllib.error.URLError as exc:
            raise ESWathuAPIError(f"Request failed for {path}: {exc.reason}", url=url) from exc

    def download(
        self,
        path: str,
        output_path: str | Path,
        params: dict[str, Any] | None = None,
    ) -> Path:
        url = self._url(path, params)
        req = urllib.request.Request(
            url,
            headers={"User-Agent": self.user_agent},
            method="GET",
        )
        dest = Path(output_path)
        dest.parent.mkdir(parents=True, exist_ok=True)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                dest.write_bytes(resp.read())
            return dest
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")[:500]
            raise ESWathuAPIError(
                f"HTTP {exc.code} downloading {path}: {body or exc.reason}",
                url=url,
                status=exc.code,
            ) from exc
        except urllib.error.URLError as exc:
            raise ESWathuAPIError(f"Download failed for {path}: {exc.reason}", url=url) from exc


class PendencyReportClient:
    """Shared client for Report_1 (/pendency), Report_12 (/report12), and Report_13 (/report13)."""

    def __init__(self, transport: _Transport, prefix: str) -> None:
        self._t = transport
        self._prefix = prefix.rstrip("/")

    @staticmethod
    def _params(
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        property_form_label: PropertyFormLabel | str | None = None,
        stage_key: str | None = None,
        pending_days_over_7: bool | None = None,
    ) -> dict[str, Any]:
        return {
            "districtCode": district_code,
            "blockCode": block_code,
            "gpCode": gp_code,
            "propertyFormLabel": property_form_label,
            "stageKey": stage_key,
            "pendingDaysOver7": pending_days_over_7,
        }

    def summary(
        self,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        property_form_label: PropertyFormLabel | str | None = None,
        stage_key: str | None = None,
        pending_days_over_7: bool | None = None,
    ) -> dict[str, Any]:
        return self._t.get_json(
            f"{self._prefix}/summary",
            self._params(district_code, block_code, gp_code, property_form_label, stage_key, pending_days_over_7),
        )

    def districts(
        self,
        *,
        district_code: int | str | None = None,
        property_form_label: PropertyFormLabel | str | None = None,
        stage_key: str | None = None,
        pending_days_over_7: bool | None = None,
    ) -> list[dict[str, Any]]:
        return self._t.get_json(
            f"{self._prefix}/districts",
            self._params(district_code, None, None, property_form_label, stage_key, pending_days_over_7),
        )

    def blocks(
        self,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        property_form_label: PropertyFormLabel | str | None = None,
        stage_key: str | None = None,
        pending_days_over_7: bool | None = None,
    ) -> list[dict[str, Any]]:
        return self._t.get_json(
            f"{self._prefix}/blocks",
            self._params(district_code, block_code, None, property_form_label, stage_key, pending_days_over_7),
        )

    def gps(
        self,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        property_form_label: PropertyFormLabel | str | None = None,
        stage_key: str | None = None,
        pending_days_over_7: bool | None = None,
    ) -> list[dict[str, Any]]:
        return self._t.get_json(
            f"{self._prefix}/gps",
            self._params(district_code, block_code, gp_code, property_form_label, stage_key, pending_days_over_7),
        )

    def applications(
        self,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        property_form_label: PropertyFormLabel | str | None = None,
        stage_key: str | None = None,
        pending_days_over_7: bool | None = None,
    ) -> list[dict[str, Any]]:
        return self._t.get_json(
            f"{self._prefix}/applications",
            self._params(district_code, block_code, gp_code, property_form_label, stage_key, pending_days_over_7),
        )

    def export_districts(self, output_path: str | Path, **filters: Any) -> Path:
        return self._t.download(f"{self._prefix}/export/districts", output_path, self._params(**filters))

    def export_blocks(self, output_path: str | Path, **filters: Any) -> Path:
        return self._t.download(f"{self._prefix}/export/blocks", output_path, self._params(**filters))

    def export_gps(self, output_path: str | Path, **filters: Any) -> Path:
        return self._t.download(f"{self._prefix}/export/gps", output_path, self._params(**filters))

    def export_applications(self, output_path: str | Path, **filters: Any) -> Path:
        return self._t.download(f"{self._prefix}/export/applications", output_path, self._params(**filters))


class Report2Client:
    """Report_2: Received, Approved, Rejected, and Pending Report (also backs Report_3)."""

    def __init__(self, transport: _Transport) -> None:
        self._t = transport

    @staticmethod
    def _params(
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        split: bool = False,
    ) -> dict[str, Any]:
        return {
            "districtCode": district_code,
            "blockCode": block_code,
            "gpCode": gp_code,
            "split": True if split else None,
        }

    def summary(self, *, district_code: int | str | None = None, block_code: str | None = None, gp_code: str | None = None, split: bool = False) -> dict[str, Any]:
        return self._t.get_json("/report2/summary", self._params(district_code, block_code, gp_code, split))

    def districts(self, *, district_code: int | str | None = None, split: bool = False) -> list[dict[str, Any]]:
        return self._t.get_json("/report2/districts", self._params(district_code, None, None, split))

    def blocks(self, *, district_code: int | str | None = None, block_code: str | None = None, split: bool = False) -> list[dict[str, Any]]:
        return self._t.get_json("/report2/blocks", self._params(district_code, block_code, None, split))

    def gps(self, *, district_code: int | str | None = None, block_code: str | None = None, gp_code: str | None = None, split: bool = False) -> list[dict[str, Any]]:
        return self._t.get_json("/report2/gps", self._params(district_code, block_code, gp_code, split))

    def properties(self, *, district_code: int | str | None = None, block_code: str | None = None, gp_code: str | None = None, split: bool = False) -> list[dict[str, Any]]:
        return self._t.get_json("/report2/properties", self._params(district_code, block_code, gp_code, split))

    def district_received_vs_disposed(self) -> list[dict[str, Any]]:
        """Report_3 aggregation derived from /report2/districts."""
        grouped: dict[str, dict[str, Any]] = {}
        for row in self.districts():
            code = str(row.get("geoCode") or "(unresolved)")
            if code in grouped:
                grouped[code]["received"] += row.get("received", 0)
                grouped[code]["approved"] += row.get("approved", 0)
            else:
                grouped[code] = {
                    "districtCode": code,
                    "districtName": row.get("geoName") or "(Unresolved)",
                    "received": row.get("received", 0),
                    "approved": row.get("approved", 0),
                }
        return list(grouped.values())

    def export_districts(self, output_path: str | Path, **filters: Any) -> Path:
        return self._t.download("/report2/export/districts", output_path, self._params(**filters))

    def export_blocks(self, output_path: str | Path, **filters: Any) -> Path:
        return self._t.download("/report2/export/blocks", output_path, self._params(**filters))

    def export_gps(self, output_path: str | Path, **filters: Any) -> Path:
        return self._t.download("/report2/export/gps", output_path, self._params(**filters))

    def export_properties(self, output_path: str | Path, **filters: Any) -> Path:
        return self._t.download("/report2/export/properties", output_path, self._params(**filters))


class PropertyStatusReportClient:
    """Shared client for Report_17 (11B), Report_18 (Gramathana), and Report_19 (11A)."""

    def __init__(self, transport: _Transport, prefix: str) -> None:
        self._t = transport
        self._prefix = prefix.rstrip("/")

    def geo(
        self,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
    ) -> list[dict[str, Any]]:
        """Note: unfiltered /report17/geo can be slow on the server; pass district_code when possible."""
        return self._t.get_json(
            f"{self._prefix}/geo",
            {"districtCode": district_code, "blockCode": block_code, "gpCode": gp_code},
        )

    def properties(
        self,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        village_code: str | None = None,
        column: StatusReportColumn | str | None = None,
        period: PeriodKey | str | None = None,
    ) -> list[dict[str, Any]]:
        return self._t.get_json(
            f"{self._prefix}/properties",
            {
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "villageCode": village_code,
                "column": column,
                "period": period,
            },
        )

    def export_geo(
        self,
        output_path: str | Path,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> Path:
        return self._t.download(
            f"{self._prefix}/export/geo",
            output_path,
            {"districtCode": district_code, "blockCode": block_code, "gpCode": gp_code, "location": location},
        )

    def export_properties(
        self,
        output_path: str | Path,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        village_code: str | None = None,
        column: StatusReportColumn | str | None = None,
        period: PeriodKey | str | None = None,
        location: str | None = None,
    ) -> Path:
        return self._t.download(
            f"{self._prefix}/export/properties",
            output_path,
            {
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "villageCode": village_code,
                "column": column,
                "period": period,
                "location": location,
            },
        )


class ESWathuReportClient:
    """Complete client for https://eswathu.karnataka.gov.in/eswathu_report_api/api."""

    def __init__(
        self,
        base_url: str = DEFAULT_BASE_URL,
        *,
        timeout: float = DEFAULT_TIMEOUT,
        user_agent: str = "eswathu-report-client/1.0",
    ) -> None:
        self._t = _Transport(base_url, timeout, user_agent)

        # Pendency report family (Report_1 hidden in UI, Report_12, Report_13)
        self.report1 = PendencyReportClient(self._t, "/pendency")
        self.pendency = self.report1
        self.report12 = PendencyReportClient(self._t, "/report12")
        self.report13 = PendencyReportClient(self._t, "/report13")

        # Received / Approved / Rejected / Pending (also backs Report_3)
        self.report2 = Report2Client(self._t)

        # Property status reports
        self.report17 = PropertyStatusReportClient(self._t, "/report17")  # 11B
        self.report18 = PropertyStatusReportClient(self._t, "/report18")  # Gramathana
        self.report19 = PropertyStatusReportClient(self._t, "/report19")  # 11A

    # ---- Master Data ----

    def get_divisions(self) -> list[dict[str, Any]]:
        return self._t.get_json("/master-data/divisions")

    def get_districts(self) -> list[dict[str, Any]]:
        return self._t.get_json("/master-data/districts")

    def get_blocks(self, district_code: int | str) -> list[dict[str, Any]]:
        return self._t.get_json("/master-data/blocks", {"districtCode": district_code})

    def get_gram_panchayats(self, district_code: int | str, block_code: str) -> list[dict[str, Any]]:
        return self._t.get_json(
            "/master-data/gram-panchayats",
            {"districtCode": district_code, "blockCode": block_code},
        )

    def get_transaction_types(self) -> list[dict[str, Any]]:
        return self._t.get_json("/master-data/transaction-types")

    # ---- Report 4: District-wise Performance ----

    def report4_districts(self, district_code: int | str | None = None) -> list[dict[str, Any]]:
        return self._t.get_json("/report4/districts", {"districtCode": district_code})

    def report4_blocks(self, district_code: int | str) -> list[dict[str, Any]]:
        return self._t.get_json("/report4/blocks", {"districtCode": district_code})

    # ---- Report 5: Executive Dashboard (hidden in UI) ----

    def report5_dashboard(self, from_date: str, to_date: str) -> dict[str, Any]:
        return self._t.get_json("/report5/dashboard", {"fromDate": from_date, "toDate": to_date})

    # ---- Report 6: Application Received / Disposal Monthly Trend (hidden in UI) ----

    def report6_monthly_trend(
        self,
        from_date: str,
        to_date: str,
        *,
        division_code: int | str | None = None,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        transaction_type: int | None = None,
    ) -> list[dict[str, Any]]:
        return self._t.get_json(
            "/report6/monthly-trend",
            {
                "fromDate": from_date,
                "toDate": to_date,
                "divisionCode": division_code,
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "transactionType": transaction_type,
            },
        )

    # ---- Report 7: Workflow Funnel (hidden in UI) ----

    def report7_dashboard(self, from_date: str, to_date: str) -> dict[str, Any]:
        return self._t.get_json("/report7/dashboard", {"fromDate": from_date, "toDate": to_date})

    # ---- Report 8: District-wise Pendency at EO Login ----

    def report8_districts(self) -> list[dict[str, Any]]:
        return self._t.get_json("/report8/districts")

    def report8_export_districts(self, output_path: str | Path) -> Path:
        return self._t.download("/report8/export/districts", output_path)

    # ---- Report 10: 11A / 11B Approved Property Count ----

    def report10_divisions(self) -> list[dict[str, Any]]:
        return self._t.get_json("/report10/divisions")

    def report10_gp_breakdown(self, division_code: int | str) -> list[dict[str, Any]]:
        return self._t.get_json(f"/report10/gp/{division_code}")

    def report10_export_gp_breakdown(self, division_code: int | str, output_path: str | Path) -> Path:
        return self._t.download(f"/report10/export/gp/{division_code}", output_path)

    # ---- Report 11: Layout Properties Report ----

    def report11_geo(
        self,
        from_date: str,
        to_date: str,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        village_code: str | None = None,
    ) -> list[dict[str, Any]]:
        return self._t.get_json(
            "/report11/geo",
            {
                "fromDate": from_date,
                "toDate": to_date,
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "villageCode": village_code,
            },
        )

    def report11_layouts(
        self,
        from_date: str,
        to_date: str,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        village_code: str | None = None,
    ) -> list[dict[str, Any]]:
        return self._t.get_json(
            "/report11/layouts",
            {
                "fromDate": from_date,
                "toDate": to_date,
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "villageCode": village_code,
            },
        )

    def report11_export_geo(
        self,
        output_path: str | Path,
        from_date: str,
        to_date: str,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        village_code: str | None = None,
        location: str | None = None,
    ) -> Path:
        return self._t.download(
            "/report11/export/geo",
            output_path,
            {
                "fromDate": from_date,
                "toDate": to_date,
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "villageCode": village_code,
                "location": location,
            },
        )

    def report11_export_layouts(
        self,
        output_path: str | Path,
        from_date: str,
        to_date: str,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        village_code: str | None = None,
        location: str | None = None,
    ) -> Path:
        return self._t.download(
            "/report11/export/layouts",
            output_path,
            {
                "fromDate": from_date,
                "toDate": to_date,
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "villageCode": village_code,
                "location": location,
            },
        )

    # ---- Report 20: Bhu-Guarantee Progress Report ----

    def report20(self, district_code: int | str | None = None) -> dict[str, Any]:
        return self._t.get_json("/report20", {"districtCode": district_code})

    def report20_export(
        self,
        output_path: str | Path,
        *,
        district_code: int | str | None = None,
        location: str | None = None,
    ) -> Path:
        return self._t.download(
            "/report20/export",
            output_path,
            {"districtCode": district_code, "location": location},
        )

    def report20_geo(
        self,
        date: str,
        *,
        division_code: int | str | None = None,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> dict[str, Any]:
        return self._t.get_json(
            "/report20/geo",
            {
                "date": date,
                "divisionCode": division_code,
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "location": location,
            },
        )

    def report20_properties(
        self,
        date: str,
        group: BhuGuaranteeGroup | str,
        column: BhuGuaranteeColumn | str,
        *,
        division_code: int | str | None = None,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> list[dict[str, Any]]:
        return self._t.get_json(
            "/report20/properties",
            {
                "date": date,
                "group": group,
                "column": column,
                "divisionCode": division_code,
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "location": location,
            },
        )

    def report20_export_geo(
        self,
        output_path: str | Path,
        date: str,
        *,
        division_code: int | str | None = None,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> Path:
        return self._t.download(
            "/report20/export/geo",
            output_path,
            {
                "date": date,
                "divisionCode": division_code,
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "location": location,
            },
        )

    def report20_export_properties(
        self,
        output_path: str | Path,
        date: str,
        group: BhuGuaranteeGroup | str,
        column: BhuGuaranteeColumn | str,
        *,
        division_code: int | str | None = None,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> Path:
        return self._t.download(
            "/report20/export/properties",
            output_path,
            {
                "date": date,
                "group": group,
                "column": column,
                "divisionCode": division_code,
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "location": location,
            },
        )

    # ---- Report 21: Bhu-Guarantee District-wise Progress Report ----

    def report21_geo(
        self,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> dict[str, Any]:
        return self._t.get_json(
            "/report21/geo",
            {
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "location": location,
            },
        )

    def report21_properties(
        self,
        group: BhuGuaranteeGroup | str,
        column: BhuGuaranteeColumn | str,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> list[dict[str, Any]]:
        return self._t.get_json(
            "/report21/properties",
            {
                "group": group,
                "column": column,
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "location": location,
            },
        )

    def report21_export_geo(
        self,
        output_path: str | Path,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> Path:
        return self._t.download(
            "/report21/export/geo",
            output_path,
            {
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "location": location,
            },
        )

    def report21_export_properties(
        self,
        output_path: str | Path,
        group: BhuGuaranteeGroup | str,
        column: BhuGuaranteeColumn | str,
        *,
        district_code: int | str | None = None,
        block_code: str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> Path:
        return self._t.download(
            "/report21/export/properties",
            output_path,
            {
                "group": group,
                "column": column,
                "districtCode": district_code,
                "blockCode": block_code,
                "gpCode": gp_code,
                "location": location,
            },
        )

    # ---- Report 22: BSK Report ----

    def report22_geo(
        self,
        *,
        division_code: int | str | None = None,
        district_code: int | str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> dict[str, Any]:
        return self._t.get_json(
            "/report22/geo",
            {
                "divisionCode": division_code,
                "districtCode": district_code,
                "gpCode": gp_code,
                "location": location,
            },
        )

    def report22_properties(
        self,
        column: BskColumn | str,
        *,
        division_code: int | str | None = None,
        district_code: int | str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> list[dict[str, Any]]:
        return self._t.get_json(
            "/report22/properties",
            {
                "column": column,
                "divisionCode": division_code,
                "districtCode": district_code,
                "gpCode": gp_code,
                "location": location,
            },
        )

    def report22_export_geo(
        self,
        output_path: str | Path,
        *,
        format: ExportFormat = "xlsx",
        division_code: int | str | None = None,
        district_code: int | str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> Path:
        return self._t.download(
            "/report22/export/geo",
            output_path,
            {
                "format": format,
                "divisionCode": division_code,
                "districtCode": district_code,
                "gpCode": gp_code,
                "location": location,
            },
        )

    def report22_export_properties(
        self,
        output_path: str | Path,
        column: BskColumn | str,
        *,
        format: ExportFormat = "xlsx",
        division_code: int | str | None = None,
        district_code: int | str | None = None,
        gp_code: str | None = None,
        location: str | None = None,
    ) -> Path:
        return self._t.download(
            "/report22/export/properties",
            output_path,
            {
                "column": column,
                "format": format,
                "divisionCode": division_code,
                "districtCode": district_code,
                "gpCode": gp_code,
                "location": location,
            },
        )


def _main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="eSwathu Core Report API CLI")
    parser.add_argument(
        "command",
        choices=[
            "divisions",
            "districts",
            "blocks",
            "gps",
            "transaction-types",
            "pendency-summary",
            "report2-summary",
            "report3-districts",
            "report4-districts",
            "report5-dashboard",
            "report6-trend",
            "report7-dashboard",
            "report8-districts",
            "report8-export",
            "report10-divisions",
            "report10-gp",
            "report11-geo",
            "report20",
            "report21-geo",
            "report22-geo",
        ],
    )
    parser.add_argument("--division-code", type=int)
    parser.add_argument("--district-code", type=int)
    parser.add_argument("--block-code")
    parser.add_argument("--from-date")
    parser.add_argument("--to-date")
    parser.add_argument("--out")
    parser.add_argument("--timeout", type=float, default=DEFAULT_TIMEOUT)
    args = parser.parse_args(argv)

    client = ESWathuReportClient(timeout=args.timeout)
    cmd = args.command

    if cmd == "divisions":
        result = client.get_divisions()
    elif cmd == "districts":
        result = client.get_districts()
    elif cmd == "blocks":
        if args.district_code is None:
            parser.error("--district-code is required for blocks")
        result = client.get_blocks(args.district_code)
    elif cmd == "gps":
        if args.district_code is None or not args.block_code:
            parser.error("--district-code and --block-code are required for gps")
        result = client.get_gram_panchayats(args.district_code, args.block_code)
    elif cmd == "transaction-types":
        result = client.get_transaction_types()
    elif cmd == "pendency-summary":
        result = client.report1.summary(district_code=args.district_code, block_code=args.block_code)
    elif cmd == "report2-summary":
        result = client.report2.summary(district_code=args.district_code, block_code=args.block_code)
    elif cmd == "report3-districts":
        result = client.report2.district_received_vs_disposed()
    elif cmd == "report4-districts":
        result = client.report4_districts(args.district_code)
    elif cmd == "report5-dashboard":
        if not args.from_date or not args.to_date:
            parser.error("--from-date and --to-date are required")
        result = client.report5_dashboard(args.from_date, args.to_date)
    elif cmd == "report6-trend":
        if not args.from_date or not args.to_date:
            parser.error("--from-date and --to-date are required")
        result = client.report6_monthly_trend(
            args.from_date,
            args.to_date,
            division_code=args.division_code,
            district_code=args.district_code,
            block_code=args.block_code,
        )
    elif cmd == "report7-dashboard":
        if not args.from_date or not args.to_date:
            parser.error("--from-date and --to-date are required")
        result = client.report7_dashboard(args.from_date, args.to_date)
    elif cmd == "report8-districts":
        result = client.report8_districts()
    elif cmd == "report8-export":
        out = args.out or "report8-district-pendency-eo.xlsx"
        saved = client.report8_export_districts(out)
        print(json.dumps({"saved": str(saved)}))
        return 0
    elif cmd == "report10-divisions":
        result = client.report10_divisions()
    elif cmd == "report10-gp":
        if args.division_code is None:
            parser.error("--division-code is required for report10-gp")
        result = client.report10_gp_breakdown(args.division_code)
    elif cmd == "report11-geo":
        if not args.from_date or not args.to_date:
            parser.error("--from-date and --to-date are required")
        result = client.report11_geo(
            args.from_date, args.to_date, district_code=args.district_code, block_code=args.block_code
        )
    elif cmd == "report20":
        result = client.report20(args.district_code)
    elif cmd == "report21-geo":
        result = client.report21_geo(district_code=args.district_code, block_code=args.block_code)
    elif cmd == "report22-geo":
        result = client.report22_geo(division_code=args.division_code, district_code=args.district_code)
    else:
        parser.error(f"Unknown command: {cmd}")
        return 2

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
