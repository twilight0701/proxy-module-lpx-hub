try {
  const obj = JSON.parse($response.body);
  if (Array.isArray(obj.listElements)) {
    obj.listElements = obj.listElements.filter((item) => !("adCategory" in item));
  }
  $done({ body: JSON.stringify(obj) });
} catch (e) {
  $done({});
}
