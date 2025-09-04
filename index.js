const express=require("express");
const app=express();
const jwt=require("jsonwebtoken");
const bcrypt=require("bcrypt");
const cookieParser=require("cookie-parser");
const path=require('path');
const userModel=require("./models/user.js");
const postModel = require("./models/post");

app.set("view engine","ejs");
app.use(express.json());
app.use(express.urlencoded({extended:true}));
app.use(cookieParser());


app.get("/",(req,res)=>{
    res.render('login');
});

app.post("/create",async(req,res)=>{
    let{username,email,password,name,age}=req.body;
    let exuser= await userModel.findOne({email});
    if(exuser) return res.status(400).send(`user already registered with this email: ${email}`);

      if (!username|| !email|| !password|| !name|| !age)return res.status(400).send("Fill all data");

    bcrypt.genSalt(10,(err,salt)=>{
        bcrypt.hash(password,salt,(err,hash)=>{
            let user=userModel.create({
                username,
                name,
                email,
                password:hash,
                age
            });
           
            res.send("User registered Successfully");
            
        })
    })
});

app.get("/create",(req,res)=>{
    res.render('create');
});

app.post("/login",async(req,res)=>{
    const{email,password}=req.body;
        let user= await userModel.findOne({email:email});//esse hum user ko dhundenge
        if(!user)res.send("Email is not registered");
        const match= await bcrypt.compare(password,user.password);
        
        if(match){
             let token=jwt.sign({email:email, userid:user._id,},"Secreate_key");
            res.cookie("token",token);
            res.redirect('/profile');
        //     return res.status(200).redirect('/profile', {
        //     username: user.username,
        //     name: user.name
        // });
        }else{
            res.send("Password is not Matching");
        }
});


//------------------------------------middleware for checking protected route ----------------//
//yaha profile route protected hai if hame isper jana hai toh pahle login hue hone chaiye isliye humne isme middleware lagaya hai-------// 
app.get("/profile",isloggedin,async(req,res)=>{
    let posts=await postModel.find().populate("user");
    let user = await userModel.findOne({ email: req.user.email });
    console.log(posts);
    // res.send("You can see this page becuase you are logged in");
    res.render('profile',{posts,user});
});

//like   route like karwane ke liye ----------------
app.get("/like/:id",isloggedin,async(req,res)=>{
let post=await postModel.findOne({_id:req.params.id}).populate("user");
if(post.likes.indexOf(req.user.userid)===-1){  //like badhene ke lie
    post.likes.push(req.user.userid);
}else{
    post.likes.splice(post.likes.indexOf(req.listenerCount.userid),1);//like akkready hai toh kamm kar dega
}
    await post.save();
    res.redirect('/profile');
});

//--------post ko edit karne ke liye route-----------------------//
app.get("/edit/:id",isloggedin,async(req,res)=>{
let post=await postModel.findOne({_id:req.params.id}).populate("user");//populates means  fetch also document data insted of userid and insert it here
    res.render('edit',{post});//edit kar rahe hai toh data bhejenge post ka
});
//----update post-------------------//
app.post("/update/:id",isloggedin,async(req,res)=>{
let post=await postModel.findOneAndUpdate({_id:req.params.id},{
    content:req.body.content});
    res.redirect("/profile");//edit kar rahe hai toh data bhejenge post ka
});

//---------------------------post creation route--------------------------------------------------////
app.post("/post",isloggedin,async(req,res)=>{
    let user=await userModel.findOne({email:req.user.email});
    let {content}=req.body;
    let post= await postModel.create({
        user:user._id,
        content
    });
    user.posts.push(post._id);
    await user.save();
    res.redirect("/profile");
});


function isloggedin(req,res,next){
 if(!req.cookies || !req.cookies.token)return res.send("If you want to see the page you must be logged in");
       else{
        let data=jwt.verify(req.cookies.token,"Secreate_key");
        req.user=data;
        next();
    }
}


//-------------------logout route----------//
app.get("/logout",(req,res)=>{
    res.cookie("token","");
    res.redirect("/");
});

app.listen(3000,()=>{
    console.log("Server running at port: 3000");
});

