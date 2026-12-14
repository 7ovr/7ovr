import { editor } from "../../../../../editor";

export async function GET(request, { params }) {
  return editor.readMedia(request, (await params).id);
}
