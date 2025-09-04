function Post({ post, onLike, onEdit }) {
  return (
    <div className="p-4 mb-3 bg-zinc-800 rounded-md">
      <h4 className="font-bold text-blue-400">@{post.user}</h4>
      <p className="mt-1">{post.content}</p>
      <p className="text-sm text-gray-400">{post.likes} likes</p>
      <div className="flex space-x-3 mt-2">
        <button 
          onClick={() => onLike(post.id)} 
          className="text-blue-400 hover:underline"
        >
          {post.liked ? "unlike" : "like"}
        </button>
        {post.isOwner && (
          <button 
            onClick={() => onEdit(post.id)} 
            className="text-yellow-400 hover:underline"
          >
            edit
          </button>
        )}
      </div>
    </div>
  );
}

export default Post;
