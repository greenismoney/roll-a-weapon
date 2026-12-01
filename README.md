# roll-a-weapon
you roll a weapon and you need to clear a level with it
<!DOCTYPE html>
<html>
<head>
    <title>WASD Character Movement</title>
    <style>
        body {
            margin: 0;
            overflow: hidden;
            background: #222;
        }

        #player {
            width: 50px;
            height: 50px;
            background: red;
            position: absolute;
            top: 200px;
            left: 200px;
        }
    </style>
</head>
<body>

<div id="player"></div>

<script>
    const player = document.getElementById("player");
    let x = 200;
    let y = 200;
    const speed = 5;

    document.addEventListener("keydown", (e) => {
        if (e.key === "w") y -= speed;     // move up
        if (e.key === "s") y += speed;     // move down
        if (e.key === "a") x -= speed;     // move left
        if (e.key === "d") x += speed;     // move right

        player.style.left = x + "px";
        player.style.top = y + "px";
    });
</script>

</body>
</html>