export function ok (res, data = null, message = 'ok') {
  return res.status(200).json({
    code: 0,
    message,
    data,
    requestId: res.req.requestId
  })
}

export function fail (res, status, code, message, details = null) {
  return res.status(status).json({
    code,
    message,
    data: details,
    requestId: res.req.requestId
  })
}
