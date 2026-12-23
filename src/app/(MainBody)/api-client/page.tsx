"use client";
import React, { useEffect, useState } from "react";
import Cookies from "js-cookie";
import { useSelector } from "react-redux";
import {
  Container,
  Card,
  CardBody,
  Row,
  Col,
  Form,
  FormGroup,
  Label,
  Input,
  Button,
  Alert,
  Badge,
  Spinner,
} from "reactstrap";
import { RootState } from "../../../Redux/Store";

// Simple in-app API client (superadmin only): enter any URL, a method, an
// optional JSON body and headers, send, and inspect the response.
// Requests are relayed by /api-client-proxy on the server so they aren't
// blocked by the browser's cross-site (CORS) rules.

type Method = "POST" | "GET" | "PUT" | "PATCH" | "DELETE";
const METHODS: Method[] = ["POST", "GET", "PUT", "PATCH", "DELETE"];

interface ApiResponse {
  status: number;
  statusText: string;
  durationMs: number;
  body: string;
  isJson: boolean;
  truncated: boolean;
}

// The last SENT request is kept in localStorage and restored when the page
// opens. It is only overwritten when a new request is sent - edits that are
// never sent don't replace it.
const STORAGE_KEY = "swiftnet_api_client_last_request";

interface SavedRequest {
  method: Method;
  url: string;
  body: string;
  headers: string;
}

const loadSavedRequest = (): Partial<SavedRequest> | null => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const saveRequest = (request: SavedRequest) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(request));
  } catch {
    // Storage full or disabled - the request still goes out.
  }
};

const statusColor = (status: number) => {
  if (status >= 200 && status < 300) return "success";
  if (status >= 300 && status < 400) return "info";
  if (status >= 400 && status < 500) return "warning";
  return "danger";
};

const monoStyle = { fontFamily: "monospace", fontSize: 13 };

const ApiClientPage: React.FC = () => {
  const user = useSelector((state: RootState) => state.user);
  const isAuthorized = user.user_type === "superadmin";

  const [method, setMethod] = useState<Method>("POST");
  const [url, setUrl] = useState<string>("");
  const [body, setBody] = useState<string>("{\n  \n}");
  const [headers, setHeaders] = useState<string>("");

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<ApiResponse | null>(null);

  // Restore the last sent request (runs in the browser only, after mount).
  useEffect(() => {
    const saved = loadSavedRequest();
    if (!saved) return;
    if (saved.method && METHODS.includes(saved.method)) setMethod(saved.method);
    if (typeof saved.url === "string") setUrl(saved.url);
    if (typeof saved.body === "string") setBody(saved.body);
    if (typeof saved.headers === "string") setHeaders(saved.headers);
  }, []);

  const methodHasBody = method !== "GET" && method !== "DELETE";

  const formatJson = (value: string, setValue: (v: string) => void, label: string) => {
    try {
      setValue(JSON.stringify(JSON.parse(value), null, 2));
      setError(null);
    } catch {
      setError(`${label} is not valid JSON.`);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResponse(null);

    if (!/^https?:\/\/\S+$/i.test(url.trim())) {
      setError("Enter a full URL starting with http:// or https://");
      return;
    }

    // Validate body and headers up front so typos don't get sent.
    let payload: string | undefined;
    if (methodHasBody && body.trim()) {
      try {
        payload = JSON.stringify(JSON.parse(body));
      } catch {
        setError("Request body is not valid JSON.");
        return;
      }
    }

    let headerObject: Record<string, string> = {};
    if (headers.trim()) {
      try {
        const parsed = JSON.parse(headers);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
        headerObject = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v)]));
      } catch {
        setError('Headers must be a JSON object, e.g. {"Authorization": "Bearer ..."}');
        return;
      }
    }

    // Persist exactly what is being sent, replacing the previous request.
    saveRequest({ method, url, body, headers });

    setLoading(true);
    try {
      const accessToken = Cookies.get("accessToken") || localStorage.getItem("accessToken");
      const res = await fetch("/api-client-proxy", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ method, url: url.trim(), body: payload, headers: headerObject }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok || !data || data.error) {
        setError(data?.error || `Relay failed with status ${res.status}`);
        return;
      }

      let pretty = data.body as string;
      let isJson = false;
      try {
        pretty = JSON.stringify(JSON.parse(data.body), null, 2);
        isJson = true;
      } catch {
        // Not JSON - show as plain text.
      }

      setResponse({
        status: data.status,
        statusText: data.statusText,
        durationMs: data.durationMs,
        body: pretty,
        isJson,
        truncated: Boolean(data.truncated),
      });
    } catch (err: any) {
      setError(`Request failed: ${err?.message || "network error"}`);
    } finally {
      setLoading(false);
    }
  };

  if (!isAuthorized) {
    return (
      <Container className="mt-5">
        <Alert color="warning">You are not authorized to view this page.</Alert>
      </Container>
    );
  }

  return (
    <Container fluid className="mt-4 mb-5">
      <h1 className="mb-4">API Client</h1>

      <Row>
        <Col lg="6" className="mb-4">
          <Card>
            <CardBody>
              <h5 className="mb-3">Request</h5>
              <Form onSubmit={handleSend}>
                <Row>
                  <Col sm="3">
                    <FormGroup>
                      <Label for="method">Method</Label>
                      <Input
                        id="method"
                        type="select"
                        value={method}
                        onChange={(e) => setMethod(e.target.value as Method)}
                      >
                        {METHODS.map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </Input>
                    </FormGroup>
                  </Col>
                  <Col sm="9">
                    <FormGroup>
                      <Label for="url">Endpoint URL</Label>
                      <Input
                        id="url"
                        type="text"
                        placeholder="https://example.com/api/endpoint"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        style={monoStyle}
                      />
                    </FormGroup>
                  </Col>
                </Row>

                <FormGroup>
                  <div className="d-flex justify-content-between align-items-center">
                    <Label for="body" className="mb-1">Request Body (JSON)</Label>
                    <Button
                      type="button"
                      color="link"
                      size="sm"
                      className="p-0"
                      onClick={() => formatJson(body, setBody, "Request body")}
                      disabled={!methodHasBody}
                    >
                      Format JSON
                    </Button>
                  </div>
                  <Input
                    id="body"
                    type="textarea"
                    rows={12}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    disabled={!methodHasBody}
                    placeholder={methodHasBody ? "" : `${method} requests are sent without a body`}
                    style={monoStyle}
                  />
                </FormGroup>

                <FormGroup>
                  <Label for="headers" className="mb-1">
                    Headers (optional, JSON)
                  </Label>
                  <Input
                    id="headers"
                    type="textarea"
                    rows={3}
                    value={headers}
                    onChange={(e) => setHeaders(e.target.value)}
                    placeholder='{"Authorization": "Bearer ..."}'
                    style={monoStyle}
                  />
                </FormGroup>

                <Button color="primary" type="submit" disabled={loading}>
                  {loading ? <><Spinner size="sm" className="me-2" />Sending...</> : "Send Request"}
                </Button>
              </Form>
            </CardBody>
          </Card>
        </Col>

        <Col lg="6" className="mb-4">
          <Card className="h-100">
            <CardBody>
              <div className="d-flex justify-content-between align-items-center mb-3">
                <h5 className="mb-0">Response</h5>
                {response && (
                  <div>
                    <Badge color={statusColor(response.status)} className="me-2">
                      {response.status} {response.statusText}
                    </Badge>
                    <small className="text-muted">{response.durationMs} ms</small>
                  </div>
                )}
              </div>

              {error && <Alert color="danger">{error}</Alert>}

              {loading && (
                <div className="text-center text-muted py-5">
                  <Spinner color="primary" />
                  <p className="mt-2 mb-0">Waiting for response...</p>
                </div>
              )}

              {!loading && !response && !error && (
                <p className="text-muted">Send a request to see the response here.</p>
              )}

              {response && (
                <>
                  <pre
                    style={{
                      background: "#f6f8fa",
                      border: "1px solid #e1e4e8",
                      borderRadius: 4,
                      padding: 12,
                      maxHeight: 520,
                      overflow: "auto",
                      fontSize: 13,
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-word",
                    }}
                  >
                    {response.body || "(empty response body)"}
                  </pre>
                  {!response.isJson && response.body && (
                    <small className="text-muted d-block">Response is not JSON - shown as plain text.</small>
                  )}
                  {response.truncated && (
                    <small className="text-muted d-block">Response was very large and has been cut off.</small>
                  )}
                </>
              )}
            </CardBody>
          </Card>
        </Col>
      </Row>
    </Container>
  );
};

export default ApiClientPage;
