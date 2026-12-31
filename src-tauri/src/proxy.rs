use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::Request;
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Router;
use reqwest::Client;
use serde_json::json;
use tauri::State as TauriState;
use url::Url;

/**
 * 原生端本机回环代理（对应 Web 端 server/proxy.js）：
 * 页面把跨源请求改写到 /__proxy/<scheme>/<host>/<path>，由本机 127.0.0.1 随机端口转发，
 * 避免 WebView 的 CORS 限制，并保持 SSE 流式逐块透传。目标来自请求路径，新增服务商无需配置；
 * 仅监听本机回环、校验 Origin，并拒绝云元数据等链路本地地址。
 */

pub const PROXY_PREFIX: &str = "/__proxy/";
const HEALTH_PATH: &str = "/__proxy/__health";

const METADATA_HOSTS: &[&str] = &["169.254.169.254", "metadata.google.internal"];

/** 不转发浏览器的来源信息与协商头（含逐跳头）：服务器间请求无需它们，且避免上游返回压缩流影响 SSE */
const DROP_REQUEST_HEADERS: &[&str] = &[
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "host",
    "origin",
    "referer",
    "cookie",
    "accept-encoding",
    "proxy-connection",
    "sec-fetch-dest",
    "sec-fetch-mode",
    "sec-fetch-site",
    "sec-fetch-user",
];

/** 不把上游的连接相关头、长度与 Cookie 透传给页面；长度交由流式响应重新决定 */
const DROP_RESPONSE_HEADERS: &[&str] = &[
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "content-length",
    "set-cookie",
];

/** 只接受应用自身页面（Tauri 生产/开发）发起代理请求，防止本机其它网页滥用 */
const ALLOWED_ORIGINS: &[&str] = &[
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
    "http://localhost:8090",
    "http://127.0.0.1:8090",
];

pub struct ProxyState {
    pub base_url: String,
}

fn contains(list: &[&str], value: &str) -> bool {
    list.iter().any(|item| *item == value)
}

/** 解析 /__proxy/<scheme>/<host>/<path>?<query>；非法或不允许的目标返回 None */
fn parse_target(raw: &str) -> Option<Url> {
    let (pathname, search) = match raw.find('?') {
        Some(index) => (&raw[..index], &raw[index + 1..]),
        None => (raw, ""),
    };
    let rest = pathname.strip_prefix(PROXY_PREFIX)?;
    let mut segments = rest.splitn(3, '/');
    let scheme = segments.next()?;
    let host = segments.next()?;
    if (scheme != "http" && scheme != "https") || host.is_empty() {
        return None;
    }
    let valid_host = host
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':' | '[' | ']'));
    if !valid_host || host.contains("..") || host.contains('@') {
        return None;
    }
    if contains(METADATA_HOSTS, &host.to_ascii_lowercase()) {
        return None;
    }
    let path = segments.next().unwrap_or("");
    let query = if search.is_empty() {
        String::new()
    } else {
        format!("?{search}")
    };
    Url::parse(&format!("{scheme}://{host}/{path}{query}")).ok()
}

/** 把目标 URL 转成页面访问的代理地址（见 parse_target） */
fn proxy_path(url: &Url) -> String {
    let scheme = url.scheme();
    let host = url.host_str().unwrap_or_default();
    let port = url.port().map(|port| format!(":{port}")).unwrap_or_default();
    let path = url.path();
    let query = url.query().map(|query| format!("?{query}")).unwrap_or_default();
    format!("{PROXY_PREFIX}{scheme}/{host}{port}{path}{query}")
}

fn text_response(status: StatusCode, message: &'static str) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(Body::from(message))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn apply_cors(mut response: Response, origin: Option<&str>) -> Response {
    let headers = response.headers_mut();
    if let Ok(value) = HeaderValue::from_str(origin.unwrap_or("*")) {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, value);
    }
    if origin.is_some() {
        headers.append(header::VARY, HeaderValue::from_static("Origin"));
    }
    response
}

/** 校验 Origin 头：无 Origin（如导航/测试）放行，应用自身页面回显，其它来源拒绝 */
fn check_origin(headers: &HeaderMap) -> Result<Option<String>, Response> {
    let Some(value) = headers.get(header::ORIGIN) else {
        return Ok(None);
    };
    let origin = value.to_str().unwrap_or("").trim().to_string();
    if contains(ALLOWED_ORIGINS, &origin) {
        Ok(Some(origin))
    } else {
        Err(text_response(StatusCode::FORBIDDEN, "Origin not allowed"))
    }
}

fn preflight(req: &Request, origin: &str) -> Response {
    let Ok(origin_value) = HeaderValue::from_str(origin) else {
        return text_response(StatusCode::FORBIDDEN, "Origin not allowed");
    };
    let allow_headers = req
        .headers()
        .get(header::ACCESS_CONTROL_REQUEST_HEADERS)
        .cloned()
        .unwrap_or_else(|| HeaderValue::from_static("*"));
    let mut response = StatusCode::NO_CONTENT.into_response();
    let headers = response.headers_mut();
    headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin_value);
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static(
            "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS, PROPFIND, PROPPATCH, MKCOL, COPY, MOVE, LOCK, UNLOCK",
        ),
    );
    headers.insert(header::ACCESS_CONTROL_ALLOW_HEADERS, allow_headers);
    headers.insert(header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("600"));
    headers.insert(
        HeaderName::from_static("access-control-allow-private-network"),
        HeaderValue::from_static("true"),
    );
    headers.insert(
        header::VARY,
        HeaderValue::from_static("Origin, Access-Control-Request-Headers"),
    );
    response
}

async fn handle(
    axum::extract::State(client): axum::extract::State<Arc<Client>>,
    req: Request,
) -> Response {
    let origin = match check_origin(req.headers()) {
        Ok(origin) => origin,
        Err(response) => return response,
    };
    if req.method() == Method::OPTIONS {
        return match origin.as_deref() {
            Some(origin) => preflight(&req, origin),
            None => text_response(StatusCode::FORBIDDEN, "Origin not allowed"),
        };
    }
    if req.uri().path() == HEALTH_PATH {
        let mut response = Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::CACHE_CONTROL, "no-store")
            .body(Body::from(json!({ "ok": true }).to_string()))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        if let Some(origin) = origin.as_deref() {
            if let Ok(value) = HeaderValue::from_str(origin) {
                response.headers_mut().insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, value);
                response.headers_mut().append(header::VARY, HeaderValue::from_static("Origin"));
            }
        }
        return response;
    }
    let raw = req
        .uri()
        .path_and_query()
        .map(|value| value.as_str().to_string())
        .unwrap_or_default();
    let Some(target) = parse_target(&raw) else {
        return apply_cors(text_response(StatusCode::BAD_REQUEST, "Invalid proxy target"), origin.as_deref());
    };
    let (parts, body) = req.into_parts();
    let Ok(method) = reqwest::Method::from_bytes(parts.method.as_str().as_bytes()) else {
        return apply_cors(text_response(StatusCode::BAD_REQUEST, "Invalid method"), origin.as_deref());
    };
    let mut headers = reqwest::header::HeaderMap::new();
    for (name, value) in parts.headers.iter() {
        if !contains(DROP_REQUEST_HEADERS, name.as_str()) {
            headers.insert(name.clone(), value.clone());
        }
    }
    let mut request = client.request(method.clone(), target.clone()).headers(headers);
    if method != reqwest::Method::GET && method != reqwest::Method::HEAD {
        request = request.body(reqwest::Body::wrap_stream(body.into_data_stream()));
    }
    let upstream = match request.send().await {
        Ok(upstream) => upstream,
        Err(_) => {
            return apply_cors(
                text_response(StatusCode::BAD_GATEWAY, "Upstream request failed"),
                origin.as_deref(),
            )
        }
    };
    let status = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let mut response_headers = HeaderMap::new();
    for (name, value) in upstream.headers().iter() {
        if !contains(DROP_RESPONSE_HEADERS, name.as_str()) {
            response_headers.insert(name.clone(), value.clone());
        }
    }
    // 重定向的 Location 改写成代理地址，否则页面会直接跳转到跨源地址，重新受 CORS 约束
    if let Some(location) = upstream.headers().get(header::LOCATION).and_then(|value| value.to_str().ok()) {
        if let Ok(redirect) = target.join(location) {
            if redirect.scheme() == "http" || redirect.scheme() == "https" {
                if let Ok(value) = HeaderValue::from_str(&proxy_path(&redirect)) {
                    response_headers.insert(header::LOCATION, value);
                }
            }
        }
    }
    let stream = Body::from_stream(upstream.bytes_stream());
    let Ok(mut response) = Response::builder().status(status).body(stream) else {
        return apply_cors(text_response(StatusCode::BAD_GATEWAY, "Upstream response failed"), origin.as_deref());
    };
    for (name, value) in response_headers.iter() {
        response.headers_mut().insert(name.clone(), value.clone());
    }
    apply_cors(response, origin.as_deref())
}

fn build_client() -> Result<Client, reqwest::Error> {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(30))
        .build()
}

fn router_with_client(client: Client) -> Router {
    Router::new().fallback(handle).with_state(Arc::new(client))
}

/** 启动本机回环代理并返回基地址；端口由系统分配，仅监听 127.0.0.1 */
pub fn start() -> std::io::Result<ProxyState> {
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0))?;
    listener.set_nonblocking(true)?;
    let address = listener.local_addr()?;
    let client = build_client().map_err(std::io::Error::other)?;
    tauri::async_runtime::spawn(async move {
        match tokio::net::TcpListener::from_std(listener) {
            Ok(listener) => {
                if let Err(error) = axum::serve(listener, router_with_client(client)).await {
                    eprintln!("本机代理停止：{error}");
                }
            }
            Err(error) => eprintln!("本机代理启动失败：{error}"),
        }
    });
    Ok(ProxyState {
        base_url: format!("http://{address}"),
    })
}

#[tauri::command]
pub fn proxy_base_url(state: TauriState<'_, ProxyState>) -> String {
    state.base_url.clone()
}

#[cfg(test)]
mod tests {
    use super::*;
    use futures_util::StreamExt;

    #[test]
    fn parse_target_mirrors_web_rules() {
        let target = parse_target("/__proxy/https/api.deepseek.com/chat/completions?x=1").unwrap();
        assert_eq!(target.as_str(), "https://api.deepseek.com/chat/completions?x=1");
        assert_eq!(proxy_path(&target), "/__proxy/https/api.deepseek.com/chat/completions?x=1");
        assert!(parse_target("/__proxy/http/169.254.169.254/latest").is_none());
        assert!(parse_target("/__proxy/http/metadata.google.internal/").is_none());
        assert!(parse_target("/__proxy/ftp/example.com/").is_none());
        assert!(parse_target("/__proxy/http/a..b/x").is_none());
        assert!(parse_target("/__proxy/http/user@example.com/").is_none());
        assert!(parse_target("/other/path").is_none());
    }

    #[tokio::test]
    async fn forwards_streaming_response_and_health() {
        let upstream = Router::new().route(
            "/sse",
            axum::routing::get(|| async {
                let stream = futures_util::stream::iter([
                    Ok::<_, std::io::Error>(axum::body::Bytes::from_static(b"data: one\n\n")),
                    Ok(axum::body::Bytes::from_static(b"data: two\n\n")),
                ]);
                axum::http::Response::builder()
                    .header(header::CONTENT_TYPE, "text/event-stream")
                    .header("x-accel-buffering", "no")
                    .body(Body::from_stream(stream))
                    .unwrap()
            }),
        );
        let upstream_listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let upstream_address = upstream_listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(upstream_listener, upstream).await;
        });

        let proxy_listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let proxy_address = proxy_listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(proxy_listener, router_with_client(build_client().unwrap())).await;
        });

        let client = reqwest::Client::new();
        let response = client
            .get(format!("http://{proxy_address}/__proxy/http/{upstream_address}/sse"))
            .header(header::ORIGIN, "http://tauri.localhost")
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.headers().get(header::CONTENT_TYPE).unwrap(), "text/event-stream");
        assert_eq!(response.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN).unwrap(), "http://tauri.localhost");
        let mut chunks = Vec::new();
        let mut stream = response.bytes_stream();
        while let Some(chunk) = stream.next().await {
            chunks.extend_from_slice(&chunk.unwrap());
        }
        assert_eq!(String::from_utf8(chunks).unwrap(), "data: one\n\ndata: two\n\n");

        let health = client
            .get(format!("http://{proxy_address}{HEALTH_PATH}"))
            .header(header::ORIGIN, "http://tauri.localhost")
            .send()
            .await
            .unwrap();
        assert_eq!(health.status(), StatusCode::OK);
        let health_body: serde_json::Value = serde_json::from_slice(&health.bytes().await.unwrap()).unwrap();
        assert_eq!(health_body["ok"], true);

        let blocked = client
            .get(format!("http://{proxy_address}{HEALTH_PATH}"))
            .header(header::ORIGIN, "https://evil.example.com")
            .send()
            .await
            .unwrap();
        assert_eq!(blocked.status(), StatusCode::FORBIDDEN);
    }
}
