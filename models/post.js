const mongoose = require("mongoose");
const postSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "user", // reference to User model
    },
  date: {type: Date,
    default: Date.now},
  content: {type: String},
  likes: [{ type: mongoose.Schema.Types.ObjectId,ref: "user"}]  //yaha per user user model ka schema
});
const Post = mongoose.model("Post", postSchema);
module.exports = Post;
