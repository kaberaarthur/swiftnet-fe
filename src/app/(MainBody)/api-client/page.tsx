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

// Simple in-app API client (superadmin only): pick a method and target,
// type an endpoint and a JSON body, send, and inspect the response.
// Requests go through the app's existing Next.js proxies (see next.config.mjs),
// so "/b2b/account-balance" with target "Backend" calls the swiftnet backend.

type Method = "POST" | "GET" | "PUT" | "PATCH" | "DELETE";
type Target = "backend" | "microservice" | "url";

const TARGETS: Record<Target, { label: string; prefix: string; placeholder: string }> = {
  backend: { label: "Backend (/backend)", prefix: "/backend", placeholder: "/b2b/account-balance" },
  microservice: { label: "Microservice (/microservice)", prefix: "/microservice", placeholder: "/api/near-expiry" },
  url: { label: "Full URL", prefix: "", placeholder: "https://example.com/api/endpoint" },
};

interface ApiResponse {
  status: number;
  statusText: string;
  durationMs: number;
  body: string;
  isJson: boolean;
}

// The last SENT request is kept in localStorage and restored when the page
// opens. It is only overwritten when a new request is sent - edits that are
// never sent don't replace it.
const STORAGE_KEY = "swiftnet_api_client_last_request";

interface SavedRequest {
  method: Method;
  target: Target;
  endpoint: string;
  body: string;
  sendToken: boolean;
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

const buildUrl = (target: Target, endpoint: string) => {
  const trimmed = endpoint.trim();
  if (target === "url") return trimmed;
  const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${TARGETS[target].prefix}${path}`;
};

const statusColor = (status: number) => {
  if (status >= 200 && status < 300) return "success";
  if (status >= 300 && status < 400) return "info";
  if (status >= 400 && status < 500) return "warning";
  return "danger";
};

const ApiClientPage: React.FC = () => {
  const user = useSelector((state: RootState) => state.user);
  const isAuthorized = user.user_type === "superadmin";

  const [method, setMethod] = useState<Method>("POST");
  const [target, setTarget] = useState<Target>("backend");
  const [endpoint, setEndpoint] = useState<string>("");
  const [body, setBody] = useState<string>("{\n  \n}");
  const [sendToken, setSendToken] = useState<boolean>(true);

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<ApiResponse | null>(null);

  // Restore the last sent request (runs in the browser only, after mount).
  useEffect(() => {
    const saved = loadSavedRequest();
    if (!saved) return;
    if (saved.method && ["POST", "GET", "PUT", "PATCH", "DELETE"].includes(saved.method)) setMethod(saved.method);
    if (saved.target && saved.target in TARGETS) setTarget(saved.target);
    if (typeof saved.endpoint === "string") setEndpoint(saved.endpoint);
    if (typeof saved.body === "string") setBody(saved.body);
    if (typeof saved.sendToken === "boolean") setSendToken(saved.sendToken);
  }, []);

  const methodHasBody = method !== "GET" && method !== "DELETE";

  const formatBody = () => {
    try {
      setBody(JSON.stringify(JSON.parse(body), null, 2));
      setError(null);
    } catch {
      setError("Request body is not valid JSON.");
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResponse(null);

    if (!endpoint.trim()) {
      setError("Please enter an endpoint.");
      return;
    }

    // Validate the body up front so typos don't get sent to the server.
    let payload: string | undefined;
    if (methodHasBody && body.trim()) {
      try {
        payload = JSON.stringify(JSON.parse(body));
      } catch {
        setError("Request body is not valid JSON.");
        return;
      }
    }

    const headers: Record<string, string> = { Accept: "application/json" };
    if (payload !== undefined) headers["Content-Type"] = "application/json";
    if (sendToken) {
      const accessToken = Cookies.get("accessToken") || localStorage.getItem("accessToken");
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    }

    // Persist exactly what is being sent, replacing the previous request.
    saveRequest({ method, target, endpoint, body, sendToken });

    setLoading(true);
    const started = performance.now();

    try {
      const res = await fetch(buildUrl(target, endpoint), { method, headers, body: payload });
      const text = await res.text();

      let pretty = text;
      let isJson = false;
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2);
        isJson = true;
      } catch {
        // Not JSON - show as plain text.
      }

      setResponse({
        status: res.status,
        statusText: res.statusText,
        durationMs: Math.round(performance.now() - started),
        body: pretty,
        isJson,
      });
    } catch (err: any) {
      // Network failure, CORS block (Full URL targets), etc.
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
                  <Col sm="4">
                    <FormGroup>
                      <Label for="method">Method</Label>
                      <Input
                        id="method"
                        type="select"
                        value={method}
                        onChange={(e) => setMethod(e.target.value as Method)}
                      >
                        {(["POST", "GET", "PUT", "PATCH", "DELETE"] as Method[]).map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </Input>
                    </FormGroup>
                  </Col>
                  <Col sm="8">
                    <FormGroup>
                      <Label for="target">Target</Label>
                      <Input
                        id="target"
                        type="select"
                        value={target}
                        onChange={(e) => setTarget(e.target.value as Target)}
                      >
                        {(Object.keys(TARGETS) as Target[]).map((t) => (
                          <option key={t} value={t}>{TARGETS[t].label}</option>
                        ))}
                      </Input>
                    </FormGroup>
                  </Col>
                </Row>

                <FormGroup>
                  <Label for="endpoint">Endpoint</Label>
                  <Input
                    id="endpoint"
                    type="text"
                    placeholder={TARGETS[target].placeholder}
                    value={endpoint}
                    onChange={(e) => setEndpoint(e.target.value)}
                    style={{ fontFamily: "monospace" }}
                  />
                  {endpoint.trim() && (
                    <small className="text-muted">
                      Will call: <code>{buildUrl(target, endpoint)}</code>
                    </small>
                  )}
                </FormGroup>

                <FormGroup>
                  <div className="d-flex justify-content-between align-items-center">
                    <Label for="body" className="mb-1">Request Body (JSON)</Label>
                    <Button
                      type="button"
                      color="link"
                      size="sm"
                      className="p-0"
                      onClick={formatBody}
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
                    style={{ fontFamily: "monospace", fontSize: 13 }}
                  />
                </FormGroup>

                <FormGroup check className="mb-3">
                  <Input
                    id="sendToken"
                    type="checkbox"
                    checked={sendToken}
                    onChange={(e) => setSendToken(e.target.checked)}
                  />
                  <Label check for="sendToken">
                    Send my login token (Authorization: Bearer ...)
                  </Label>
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
                    <small className="text-muted">Response is not JSON - shown as plain text.</small>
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
