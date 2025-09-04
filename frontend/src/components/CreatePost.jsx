import { useState } from "react";

function CreatePost({ onSubmit }) {
  const [text, setText] = useState("");

  const handleSubmit = (e) => {
    e.preventDefault();
    if (text.trim()) {
      onSubmit(text);
      setText("");
    }
  };

  return (
    <form onSubmit={handleSubmit} className="mb-6">
      <textarea
        className="w-full p-2 rounded bg-zinc-800 text-white"
        rows="3"
        placeholder="Write your post here..."
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button className="mt-2 px-4 py-2 bg-blue-600 rounded text-white hover:bg-blue-500">
        Submit Post
      </button>
    </form>
  );
}

export default CreatePost;
