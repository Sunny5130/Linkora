const mongoose=require("mongoose");
mongoose.connect(`mongodb://localhost:27017/post`)
.then(()=>{
    console.log("Database connected");
});
const userSchema=mongoose.Schema({
    username:String,
    name: String,
    email:String,
    password:String,
    age:Number,
    posts:[{type:mongoose.Schema.Types.ObjectId,ref:"Post"}],  //yaha per Post post model ka schema hai

});
const user=mongoose.model("user",userSchema);
module.exports=user;